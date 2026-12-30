// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/metatx/ERC2771ContextUpgradeable.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

interface IInstitutionRegistry {
    function isInstitutionActive(bytes32 institutionId) external view returns (bool);
}

interface IGroth16Verifier {
    function verifyProof(
        uint256[2] calldata _pA,
        uint256[2][2] calldata _pB,
        uint256[2] calldata _pC,
        uint256[2] calldata _pubSignals
    ) external view returns (bool);
}

/**
 * @title GradeRegistryUpgradeable
 * @notice Core UUPS-upgradeable smart contract for VeriGrade ZK:
 *         - Multi-institution academic course management (InstitutionRegistry)
 *         - Merkle Tree batch anchoring (O(1) constant gas for any class size)
 *         - EIP-712 / ERC-2771 Gasless meta-transactions for lecturers & deans
 *         - 2-step Multi-Approval grade appeal workflow with immutable Audit Trail
 *         - Tamper-evident PDF SHA-256 anchoring
 *         - On-chain Bitmap revocation (256 documents per storage slot, W3C Bitstring concept)
 *         - Poseidon GPA commitment storage & Groth16 ZK-SNARK on-chain verification
 */
contract GradeRegistryUpgradeable is
    Initializable,
    AccessControlUpgradeable,
    PausableUpgradeable,
    UUPSUpgradeable,
    ERC2771ContextUpgradeable
{
    bytes32 public constant SCHOOL_ADMIN_ROLE = keccak256("SCHOOL_ADMIN_ROLE");
    bytes32 public constant DEAN_ROLE = keccak256("DEAN_ROLE");
    bytes32 public constant LECTURER_ROLE = keccak256("LECTURER_ROLE");

    uint16 public constant MAX_SCORE_SCALED = 1000; // 10.00 * 100

    enum AppealStatus {
        Pending,
        DeanApproved,
        Executed,
        Rejected
    }

    struct CourseRecord {
        bytes32 institutionId;
        bytes32 courseKey;
        string semester;
        string courseCode;
        string courseName;
        address lecturer;
        bytes32 merkleRoot;
        bytes32 pdfHash;
        string ipfsCid;
        uint32 studentCount;
        uint32 version;
        uint64 updatedAt;
        bool locked;
        bool exists;
    }

    struct GradeAppeal {
        uint256 appealId;
        bytes32 courseKey;
        bytes32 studentIdHash;
        uint16 oldScore;
        uint16 newScore;
        bytes32 newMerkleRoot;
        bytes32 newPdfHash;
        string newIpfsCid;
        string reasonCid;
        address proposer;
        address deanApprover;
        address adminApprover;
        uint64 createdAt;
        uint64 resolvedAt;
        AppealStatus status;
    }

    IInstitutionRegistry public institutionRegistry;
    IGroth16Verifier public zkVerifier;

    mapping(bytes32 => CourseRecord) private _courses;
    bytes32[] private _courseKeys;

    uint256 public nextAppealId;
    mapping(uint256 => GradeAppeal) private _appeals;

    // institutionId => studentIdHash => Poseidon(gpaScaled, salt)
    mapping(bytes32 => mapping(bytes32 => uint256)) public gpaCommitments;

    // On-chain Bitmap revocation: bucket (docIndex >> 8) => 256-bit mask
    mapping(uint256 => uint256) private _revocationBitmap;

    // Events (Immutable Audit Trail)
    event CourseCreated(
        bytes32 indexed courseKey,
        bytes32 indexed institutionId,
        string semester,
        string courseCode,
        address indexed lecturer
    );
    event GradesAnchored(
        bytes32 indexed courseKey,
        bytes32 indexed merkleRoot,
        bytes32 pdfHash,
        string ipfsCid,
        uint32 studentCount,
        uint32 version,
        address indexed submittedBy
    );
    event CourseLocked(bytes32 indexed courseKey, address indexed lockedBy, uint64 timestamp);
    event GradeAppealProposed(
        uint256 indexed appealId,
        bytes32 indexed courseKey,
        bytes32 indexed studentIdHash,
        uint16 oldScore,
        uint16 newScore,
        string reasonCid,
        address proposer
    );
    event GradeAppealDeanApproved(uint256 indexed appealId, address indexed dean);
    event GradeAppealExecuted(
        uint256 indexed appealId,
        bytes32 indexed courseKey,
        bytes32 indexed studentIdHash,
        uint16 oldScore,
        uint16 newScore,
        bytes32 newMerkleRoot,
        uint32 newVersion,
        address adminApprover
    );
    event GradeAppealRejected(uint256 indexed appealId, address indexed rejectedBy, string reason);
    event GpaCommitmentAnchored(
        bytes32 indexed institutionId,
        bytes32 indexed studentIdHash,
        uint256 commitment,
        address indexed anchoredBy
    );
    event DocumentRevoked(uint256 indexed docIndex, address indexed revokedBy);
    event ZkVerifierUpdated(address indexed newVerifier);

    // Custom errors
    error InactiveInstitution(bytes32 institutionId);
    error CourseAlreadyExists(bytes32 courseKey);
    error CourseNotFound(bytes32 courseKey);
    error CourseAlreadyLocked(bytes32 courseKey);
    error CourseNotLocked(bytes32 courseKey);
    error UnauthorizedLecturer(address caller, address assigned);
    error InvalidScore(uint16 score);
    error InvalidRoot();
    error InvalidAddress();
    error AppealNotFound(uint256 appealId);
    error InvalidAppealState(AppealStatus current, AppealStatus expected);
    error SelfApprovalForbidden();
    error CommitmentNotFound();
    error ArrayLengthMismatch();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor(address trustedForwarder) ERC2771ContextUpgradeable(trustedForwarder) {
        _disableInitializers();
    }

    function initialize(
        address superAdmin,
        address institutionRegistryAddr,
        address zkVerifierAddr
    ) public initializer {
        if (superAdmin == address(0) || institutionRegistryAddr == address(0)) {
            revert InvalidAddress();
        }
        __AccessControl_init();
        __Pausable_init();

        _grantRole(DEFAULT_ADMIN_ROLE, superAdmin);
        _grantRole(SCHOOL_ADMIN_ROLE, superAdmin);

        institutionRegistry = IInstitutionRegistry(institutionRegistryAddr);
        zkVerifier = IGroth16Verifier(zkVerifierAddr);
        nextAppealId = 1;
    }

    // ==================== ADMIN CONFIGURATION ====================

    function setZkVerifier(address newVerifier) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newVerifier == address(0)) revert InvalidAddress();
        zkVerifier = IGroth16Verifier(newVerifier);
        emit ZkVerifierUpdated(newVerifier);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ==================== COURSE & MERKLE ANCHORING ====================

    function computeCourseKey(
        bytes32 institutionId,
        string memory semester,
        string memory courseCode
    ) public pure returns (bytes32) {
        return keccak256(abi.encode(institutionId, semester, courseCode));
    }

    function createCourse(
        bytes32 institutionId,
        string calldata semester,
        string calldata courseCode,
        string calldata courseName,
        address lecturer
    ) external onlyRole(SCHOOL_ADMIN_ROLE) whenNotPaused returns (bytes32 courseKey) {
        if (!institutionRegistry.isInstitutionActive(institutionId)) {
            revert InactiveInstitution(institutionId);
        }
        if (lecturer == address(0)) revert InvalidAddress();

        courseKey = computeCourseKey(institutionId, semester, courseCode);
        if (_courses[courseKey].exists) revert CourseAlreadyExists(courseKey);

        _courses[courseKey] = CourseRecord({
            institutionId: institutionId,
            courseKey: courseKey,
            semester: semester,
            courseCode: courseCode,
            courseName: courseName,
            lecturer: lecturer,
            merkleRoot: bytes32(0),
            pdfHash: bytes32(0),
            ipfsCid: "",
            studentCount: 0,
            version: 0,
            updatedAt: uint64(block.timestamp),
            locked: false,
            exists: true
        });
        _courseKeys.push(courseKey);

        emit CourseCreated(courseKey, institutionId, semester, courseCode, lecturer);
    }

    /**
     * @notice Anchors an entire class's grades in O(1) gas using a Merkle Root.
     *         Supports Gasless EIP-712 Meta-Transactions via EduForwarder.
     */
    function anchorCourseGrades(
        bytes32 courseKey,
        bytes32 merkleRoot,
        bytes32 pdfHash,
        string calldata ipfsCid,
        uint32 studentCount
    ) external whenNotPaused {
        CourseRecord storage course = _courses[courseKey];
        if (!course.exists) revert CourseNotFound(courseKey);
        if (course.locked) revert CourseAlreadyLocked(courseKey);
        if (merkleRoot == bytes32(0)) revert InvalidRoot();

        address sender = _msgSender();
        if (sender != course.lecturer && !hasRole(SCHOOL_ADMIN_ROLE, sender)) {
            revert UnauthorizedLecturer(sender, course.lecturer);
        }

        course.merkleRoot = merkleRoot;
        course.pdfHash = pdfHash;
        course.ipfsCid = ipfsCid;
        course.studentCount = studentCount;
        course.version += 1;
        course.updatedAt = uint64(block.timestamp);

        emit GradesAnchored(
            courseKey,
            merkleRoot,
            pdfHash,
            ipfsCid,
            studentCount,
            course.version,
            sender
        );
    }

    /**
     * @notice Locks a course so no single user can overwrite grades directly.
     *         Any subsequent grade change must pass the 2-step Multi-Approval Appeal workflow.
     */
    function lockCourse(bytes32 courseKey) external onlyRole(SCHOOL_ADMIN_ROLE) whenNotPaused {
        CourseRecord storage course = _courses[courseKey];
        if (!course.exists) revert CourseNotFound(courseKey);
        if (course.locked) revert CourseAlreadyLocked(courseKey);
        if (course.merkleRoot == bytes32(0)) revert InvalidRoot();

        course.locked = true;
        course.updatedAt = uint64(block.timestamp);

        emit CourseLocked(courseKey, _msgSender(), uint64(block.timestamp));
    }

    // ==================== MULTI-APPROVAL APPEAL WORKFLOW ====================

    /**
     * @notice Step 1: Lecturer proposes a grade appeal after course is locked.
     *         Supports Gasless EIP-712 Meta-Transactions.
     */
    function proposeGradeAppeal(
        bytes32 courseKey,
        bytes32 studentIdHash,
        uint16 oldScore,
        uint16 newScore,
        bytes32 newMerkleRoot,
        bytes32 newPdfHash,
        string calldata newIpfsCid,
        string calldata reasonCid
    ) external whenNotPaused returns (uint256 appealId) {
        CourseRecord storage course = _courses[courseKey];
        if (!course.exists) revert CourseNotFound(courseKey);
        if (!course.locked) revert CourseNotLocked(courseKey);
        if (oldScore > MAX_SCORE_SCALED) revert InvalidScore(oldScore);
        if (newScore > MAX_SCORE_SCALED) revert InvalidScore(newScore);
        if (newMerkleRoot == bytes32(0)) revert InvalidRoot();

        address sender = _msgSender();
        if (sender != course.lecturer && !hasRole(SCHOOL_ADMIN_ROLE, sender)) {
            revert UnauthorizedLecturer(sender, course.lecturer);
        }

        appealId = nextAppealId++;
        _appeals[appealId] = GradeAppeal({
            appealId: appealId,
            courseKey: courseKey,
            studentIdHash: studentIdHash,
            oldScore: oldScore,
            newScore: newScore,
            newMerkleRoot: newMerkleRoot,
            newPdfHash: newPdfHash,
            newIpfsCid: newIpfsCid,
            reasonCid: reasonCid,
            proposer: sender,
            deanApprover: address(0),
            adminApprover: address(0),
            createdAt: uint64(block.timestamp),
            resolvedAt: 0,
            status: AppealStatus.Pending
        });

        emit GradeAppealProposed(
            appealId,
            courseKey,
            studentIdHash,
            oldScore,
            newScore,
            reasonCid,
            sender
        );
    }

    /**
     * @notice Step 2: Dean approves the appeal (anti-collusion: cannot self-approve).
     */
    function approveAppealByDean(uint256 appealId) external onlyRole(DEAN_ROLE) whenNotPaused {
        GradeAppeal storage appeal = _appeals[appealId];
        if (appeal.appealId == 0) revert AppealNotFound(appealId);
        if (appeal.status != AppealStatus.Pending) {
            revert InvalidAppealState(appeal.status, AppealStatus.Pending);
        }

        address sender = _msgSender();
        if (sender == appeal.proposer) revert SelfApprovalForbidden();

        appeal.deanApprover = sender;
        appeal.status = AppealStatus.DeanApproved;

        emit GradeAppealDeanApproved(appealId, sender);
    }

    /**
     * @notice Step 3: Academic Affairs Admin executes the final approval and updates Merkle Root.
     */
    function approveAppealByAdmin(uint256 appealId) external onlyRole(SCHOOL_ADMIN_ROLE) whenNotPaused {
        GradeAppeal storage appeal = _appeals[appealId];
        if (appeal.appealId == 0) revert AppealNotFound(appealId);
        if (appeal.status != AppealStatus.DeanApproved) {
            revert InvalidAppealState(appeal.status, AppealStatus.DeanApproved);
        }

        address sender = _msgSender();
        if (sender == appeal.proposer || sender == appeal.deanApprover) {
            revert SelfApprovalForbidden();
        }

        CourseRecord storage course = _courses[appeal.courseKey];
        course.merkleRoot = appeal.newMerkleRoot;
        course.pdfHash = appeal.newPdfHash;
        course.ipfsCid = appeal.newIpfsCid;
        course.version += 1;
        course.updatedAt = uint64(block.timestamp);

        appeal.adminApprover = sender;
        appeal.resolvedAt = uint64(block.timestamp);
        appeal.status = AppealStatus.Executed;

        emit GradeAppealExecuted(
            appealId,
            appeal.courseKey,
            appeal.studentIdHash,
            appeal.oldScore,
            appeal.newScore,
            appeal.newMerkleRoot,
            course.version,
            sender
        );
    }

    function rejectAppeal(uint256 appealId, string calldata reason) external whenNotPaused {
        address sender = _msgSender();
        if (!hasRole(DEAN_ROLE, sender) && !hasRole(SCHOOL_ADMIN_ROLE, sender)) {
            revert AccessControlUnauthorizedAccount(sender, DEAN_ROLE);
        }

        GradeAppeal storage appeal = _appeals[appealId];
        if (appeal.appealId == 0) revert AppealNotFound(appealId);
        if (appeal.status != AppealStatus.Pending && appeal.status != AppealStatus.DeanApproved) {
            revert InvalidAppealState(appeal.status, AppealStatus.Pending);
        }

        appeal.status = AppealStatus.Rejected;
        appeal.resolvedAt = uint64(block.timestamp);

        emit GradeAppealRejected(appealId, sender, reason);
    }

    // ==================== CRYPTOGRAPHIC & ZK-SNARK VERIFICATION ====================

    /**
     * @notice Computes double-hashed leaf matching OpenZeppelin StandardMerkleTree
     *         to prevent second-preimage attacks.
     */
    function computeGradeLeaf(
        bytes32 studentIdHash,
        bytes32 courseKey,
        uint16 scoreScaled,
        bytes32 salt
    ) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(studentIdHash, courseKey, scoreScaled, salt))));
    }

    /**
     * @notice Selective Disclosure Verification: proves a single course grade without
     *         revealing any other courses in the student's transcript. (0 gas view call)
     */
    function verifyGradeInclusion(
        bytes32 courseKey,
        bytes32 studentIdHash,
        uint16 scoreScaled,
        bytes32 salt,
        bytes32[] calldata proof
    ) external view returns (bool) {
        CourseRecord storage course = _courses[courseKey];
        if (!course.exists || course.merkleRoot == bytes32(0)) return false;
        bytes32 leaf = computeGradeLeaf(studentIdHash, courseKey, scoreScaled, salt);
        return MerkleProof.verify(proof, course.merkleRoot, leaf);
    }

    function verifyDocumentPdfHash(bytes32 courseKey, bytes32 pdfHash) external view returns (bool) {
        CourseRecord storage course = _courses[courseKey];
        if (!course.exists || course.pdfHash == bytes32(0)) return false;
        return course.pdfHash == pdfHash;
    }

    function setGpaCommitment(
        bytes32 institutionId,
        bytes32 studentIdHash,
        uint256 commitment
    ) external onlyRole(SCHOOL_ADMIN_ROLE) whenNotPaused {
        if (!institutionRegistry.isInstitutionActive(institutionId)) {
            revert InactiveInstitution(institutionId);
        }
        gpaCommitments[institutionId][studentIdHash] = commitment;
        emit GpaCommitmentAnchored(institutionId, studentIdHash, commitment, _msgSender());
    }

    function batchSetGpaCommitments(
        bytes32 institutionId,
        bytes32[] calldata studentIdHashes,
        uint256[] calldata commitments
    ) external onlyRole(SCHOOL_ADMIN_ROLE) whenNotPaused {
        if (!institutionRegistry.isInstitutionActive(institutionId)) {
            revert InactiveInstitution(institutionId);
        }
        if (studentIdHashes.length != commitments.length) revert ArrayLengthMismatch();

        address sender = _msgSender();
        for (uint256 i = 0; i < studentIdHashes.length; i++) {
            gpaCommitments[institutionId][studentIdHashes[i]] = commitments[i];
            emit GpaCommitmentAnchored(institutionId, studentIdHashes[i], commitments[i], sender);
        }
    }

    /**
     * @notice On-chain Groth16 ZK-SNARK verification bound to the university's official
     *         Poseidon GPA commitment. Proves GPA >= threshold without revealing actual GPA.
     */
    function verifyGpaThresholdZK(
        bytes32 institutionId,
        bytes32 studentIdHash,
        uint256 threshold,
        uint256[2] calldata pA,
        uint256[2][2] calldata pB,
        uint256[2] calldata pC
    ) external view returns (bool isValid, uint256 anchoredCommitment) {
        anchoredCommitment = gpaCommitments[institutionId][studentIdHash];
        if (anchoredCommitment == 0 || address(zkVerifier) == address(0)) {
            return (false, 0);
        }
        uint256[2] memory pubSignals = [threshold, anchoredCommitment];
        isValid = zkVerifier.verifyProof(pA, pB, pC, pubSignals);
    }

    // ==================== ON-CHAIN BITMAP REVOCATION (256 PER SLOT) ====================

    function revokeDocumentIndex(uint256 docIndex) external onlyRole(SCHOOL_ADMIN_ROLE) {
        uint256 bucket = docIndex >> 8;
        uint256 mask = 1 << (docIndex & 0xff);
        _revocationBitmap[bucket] |= mask;
        emit DocumentRevoked(docIndex, _msgSender());
    }

    function batchRevokeDocumentIndices(
        uint256[] calldata docIndices
    ) external onlyRole(SCHOOL_ADMIN_ROLE) {
        address sender = _msgSender();
        for (uint256 i = 0; i < docIndices.length; i++) {
            uint256 idx = docIndices[i];
            _revocationBitmap[idx >> 8] |= (1 << (idx & 0xff));
            emit DocumentRevoked(idx, sender);
        }
    }

    function isDocumentRevoked(uint256 docIndex) external view returns (bool) {
        uint256 bucket = docIndex >> 8;
        uint256 mask = 1 << (docIndex & 0xff);
        return (_revocationBitmap[bucket] & mask) != 0;
    }

    // ==================== GETTERS ====================

    function getCourse(bytes32 courseKey) external view returns (CourseRecord memory) {
        if (!_courses[courseKey].exists) revert CourseNotFound(courseKey);
        return _courses[courseKey];
    }

    function getAllCourseKeys() external view returns (bytes32[] memory) {
        return _courseKeys;
    }

    function getAppeal(uint256 appealId) external view returns (GradeAppeal memory) {
        if (_appeals[appealId].appealId == 0) revert AppealNotFound(appealId);
        return _appeals[appealId];
    }

    function version() external pure virtual returns (string memory) {
        return "1.0.0";
    }

    // ==================== UUPS & ERC-2771 OVERRIDES ====================

    function _authorizeUpgrade(address newImplementation) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function _msgSender()
        internal
        view
        override(ContextUpgradeable, ERC2771ContextUpgradeable)
        returns (address)
    {
        return ERC2771ContextUpgradeable._msgSender();
    }

    function _msgData()
        internal
        view
        override(ContextUpgradeable, ERC2771ContextUpgradeable)
        returns (bytes calldata)
    {
        return ERC2771ContextUpgradeable._msgData();
    }

    function _contextSuffixLength()
        internal
        view
        override(ContextUpgradeable, ERC2771ContextUpgradeable)
        returns (uint256)
    {
        return ERC2771ContextUpgradeable._contextSuffixLength();
    }

    // Storage gap for safe future UUPS upgrades
    uint256[40] private __gap;
}
