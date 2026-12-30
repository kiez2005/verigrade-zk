// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/metatx/ERC2771Context.sol";

interface IERC5192 {
    event Locked(uint256 tokenId);
    event Unlocked(uint256 tokenId);
    function locked(uint256 tokenId) external view returns (bool);
}

/**
 * @title AcademicCredentialSBT
 * @notice Soulbound Academic Transcript, Diploma & Micro-Credential NFT (ERC-5192).
 *         - Strictly non-transferable between wallets (Soulbound)
 *         - W3C Verifiable Credential 2.0 / OpenBadges 3.0 metadata URI on IPFS
 *         - Gas-efficient On-chain Bitmap Revocation (256 tokens per slot)
 *         - Built-in Revoke & Re-issue lifecycle for lost wallet recovery
 */
contract AcademicCredentialSBT is ERC721URIStorage, AccessControl, ERC2771Context, IERC5192 {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    enum CredentialType {
        SemesterTranscript,
        GraduationDiploma,
        MicroCredential
    }

    struct CredentialMeta {
        bytes32 institutionId;
        bytes32 studentIdHash;
        CredentialType credType;
        bytes32 documentHash;      // SHA-256 of W3C VC JSON or PDF
        uint64 issuedAt;
        uint256 replacedByTokenId; // Non-zero if re-issued to a recovered wallet
    }

    uint256 private _nextTokenId = 1;
    mapping(uint256 => CredentialMeta) private _metadata;
    mapping(bytes32 => uint256[]) private _studentTokens;
    mapping(uint256 => uint256) private _revokedBitmap;

    event CredentialIssued(
        uint256 indexed tokenId,
        bytes32 indexed institutionId,
        bytes32 indexed studentIdHash,
        address recipient,
        CredentialType credType,
        bytes32 documentHash,
        string tokenURI
    );
    event CredentialRevoked(uint256 indexed tokenId, string reason, address indexed revokedBy);
    event CredentialReissued(
        uint256 indexed oldTokenId,
        uint256 indexed newTokenId,
        address indexed newRecipient
    );

    error SoulboundTransferBlocked();
    error TokenNotFound(uint256 tokenId);
    error AlreadyRevoked(uint256 tokenId);
    error InvalidAddress();

    constructor(
        address admin,
        address trustedForwarder
    ) ERC721("VeriGrade Academic Credential", "VGRADE-SBT") ERC2771Context(trustedForwarder) {
        if (admin == address(0)) revert InvalidAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
    }

    function issueCredential(
        address recipient,
        bytes32 institutionId,
        bytes32 studentIdHash,
        CredentialType credType,
        bytes32 documentHash,
        string calldata uri
    ) public onlyRole(ISSUER_ROLE) returns (uint256 tokenId) {
        if (recipient == address(0)) revert InvalidAddress();

        tokenId = _nextTokenId++;
        _safeMint(recipient, tokenId);
        _setTokenURI(tokenId, uri);

        _metadata[tokenId] = CredentialMeta({
            institutionId: institutionId,
            studentIdHash: studentIdHash,
            credType: credType,
            documentHash: documentHash,
            issuedAt: uint64(block.timestamp),
            replacedByTokenId: 0
        });
        _studentTokens[studentIdHash].push(tokenId);

        emit Locked(tokenId);
        emit CredentialIssued(
            tokenId,
            institutionId,
            studentIdHash,
            recipient,
            credType,
            documentHash,
            uri
        );
    }

    function revokeCredential(
        uint256 tokenId,
        string memory reason
    ) public onlyRole(ISSUER_ROLE) {
        if (_ownerOf(tokenId) == address(0)) revert TokenNotFound(tokenId);
        if (isRevoked(tokenId)) revert AlreadyRevoked(tokenId);

        _revokedBitmap[tokenId >> 8] |= (1 << (tokenId & 0xff));
        emit CredentialRevoked(tokenId, reason, _msgSender());
    }

    /**
     * @notice Lost-wallet recovery: revokes old SBT and issues replacement SBT to the student's new wallet.
     */
    function reissueCredential(
        uint256 oldTokenId,
        address newRecipient,
        string calldata newUri
    ) external onlyRole(ISSUER_ROLE) returns (uint256 newTokenId) {
        if (_ownerOf(oldTokenId) == address(0)) revert TokenNotFound(oldTokenId);
        if (newRecipient == address(0)) revert InvalidAddress();

        if (!isRevoked(oldTokenId)) {
            revokeCredential(oldTokenId, "Wallet recovery reissue");
        }

        CredentialMeta storage oldMeta = _metadata[oldTokenId];
        newTokenId = issueCredential(
            newRecipient,
            oldMeta.institutionId,
            oldMeta.studentIdHash,
            oldMeta.credType,
            oldMeta.documentHash,
            newUri
        );

        oldMeta.replacedByTokenId = newTokenId;
        emit CredentialReissued(oldTokenId, newTokenId, newRecipient);
    }

    function isRevoked(uint256 tokenId) public view returns (bool) {
        return (_revokedBitmap[tokenId >> 8] & (1 << (tokenId & 0xff))) != 0;
    }

    function isCredentialValid(uint256 tokenId) external view returns (bool) {
        return _ownerOf(tokenId) != address(0) && !isRevoked(tokenId);
    }

    function getCredentialMeta(uint256 tokenId) external view returns (CredentialMeta memory) {
        if (_ownerOf(tokenId) == address(0)) revert TokenNotFound(tokenId);
        return _metadata[tokenId];
    }

    function getTokensByStudent(bytes32 studentIdHash) external view returns (uint256[] memory) {
        return _studentTokens[studentIdHash];
    }

    function totalIssued() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    // ==================== ERC-5192 SOULBOUND ENFORCEMENT ====================

    function locked(uint256 tokenId) external view override returns (bool) {
        if (_ownerOf(tokenId) == address(0)) revert TokenNotFound(tokenId);
        return true;
    }

    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);
        // Allow mint (from == 0) and burn (to == 0), block all peer-to-peer transfers
        if (from != address(0) && to != address(0)) {
            revert SoulboundTransferBlocked();
        }
        return super._update(to, tokenId, auth);
    }

    // ==================== ERC-2771 & INTERFACE OVERRIDES ====================

    function _msgSender() internal view override(Context, ERC2771Context) returns (address) {
        return ERC2771Context._msgSender();
    }

    function _msgData() internal view override(Context, ERC2771Context) returns (bytes calldata) {
        return ERC2771Context._msgData();
    }

    function _contextSuffixLength()
        internal
        view
        override(Context, ERC2771Context)
        returns (uint256)
    {
        return ERC2771Context._contextSuffixLength();
    }

    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC721URIStorage, AccessControl) returns (bool) {
        return interfaceId == type(IERC5192).interfaceId || super.supportsInterface(interfaceId);
    }
}
