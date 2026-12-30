// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title InstitutionRegistry
 * @notice Multi-institution trust registry (Ministry of Education / Consortium layer).
 *         Prevents smart contract spoofing by binding each authorized university's
 *         on-chain identity to its institutional domain (DNS-TXT / did:web) and admin wallet.
 */
contract InstitutionRegistry is AccessControl {
    bytes32 public constant MINISTRY_ADMIN_ROLE = DEFAULT_ADMIN_ROLE;

    struct Institution {
        bytes32 id;
        string code;          // e.g., "UIT", "HUST"
        string name;          // Full university name
        string domain;        // Official domain for DNS-TXT proof, e.g., "uit.edu.vn"
        string did;           // Decentralized Identifier, e.g., "did:web:uit.edu.vn"
        address adminWallet;  // University Academic Affairs wallet
        bool active;
        uint64 registeredAt;
    }

    mapping(bytes32 => Institution) private _institutions;
    bytes32[] private _institutionIds;

    event InstitutionRegistered(
        bytes32 indexed institutionId,
        string code,
        string name,
        string domain,
        address indexed adminWallet
    );
    event InstitutionStatusUpdated(bytes32 indexed institutionId, bool active);
    event InstitutionDomainUpdated(bytes32 indexed institutionId, string newDomain, string newDid);

    error InstitutionAlreadyExists(bytes32 institutionId);
    error InstitutionNotFound(bytes32 institutionId);
    error InvalidAddress();
    error EmptyField();

    constructor(address ministryAdmin) {
        if (ministryAdmin == address(0)) revert InvalidAddress();
        _grantRole(MINISTRY_ADMIN_ROLE, ministryAdmin);
    }

    function registerInstitution(
        string calldata code,
        string calldata name,
        string calldata domain,
        string calldata did,
        address adminWallet
    ) external onlyRole(MINISTRY_ADMIN_ROLE) returns (bytes32 institutionId) {
        if (bytes(code).length == 0 || bytes(name).length == 0 || bytes(domain).length == 0) {
            revert EmptyField();
        }
        if (adminWallet == address(0)) revert InvalidAddress();

        institutionId = keccak256(abi.encodePacked(code));
        if (_institutions[institutionId].registeredAt != 0) {
            revert InstitutionAlreadyExists(institutionId);
        }

        _institutions[institutionId] = Institution({
            id: institutionId,
            code: code,
            name: name,
            domain: domain,
            did: did,
            adminWallet: adminWallet,
            active: true,
            registeredAt: uint64(block.timestamp)
        });
        _institutionIds.push(institutionId);

        emit InstitutionRegistered(institutionId, code, name, domain, adminWallet);
    }

    function setInstitutionActive(
        bytes32 institutionId,
        bool active
    ) external onlyRole(MINISTRY_ADMIN_ROLE) {
        if (_institutions[institutionId].registeredAt == 0) {
            revert InstitutionNotFound(institutionId);
        }
        _institutions[institutionId].active = active;
        emit InstitutionStatusUpdated(institutionId, active);
    }

    function updateInstitutionDomain(
        bytes32 institutionId,
        string calldata newDomain,
        string calldata newDid
    ) external onlyRole(MINISTRY_ADMIN_ROLE) {
        if (_institutions[institutionId].registeredAt == 0) {
            revert InstitutionNotFound(institutionId);
        }
        if (bytes(newDomain).length == 0) revert EmptyField();
        _institutions[institutionId].domain = newDomain;
        _institutions[institutionId].did = newDid;
        emit InstitutionDomainUpdated(institutionId, newDomain, newDid);
    }

    function isInstitutionActive(bytes32 institutionId) external view returns (bool) {
        return _institutions[institutionId].active;
    }

    function getInstitution(bytes32 institutionId) external view returns (Institution memory) {
        if (_institutions[institutionId].registeredAt == 0) {
            revert InstitutionNotFound(institutionId);
        }
        return _institutions[institutionId];
    }

    function verifyIssuerDomain(
        bytes32 institutionId,
        string calldata claimedDomain
    ) external view returns (bool) {
        Institution storage inst = _institutions[institutionId];
        if (!inst.active) return false;
        return keccak256(bytes(inst.domain)) == keccak256(bytes(claimedDomain));
    }

    function getAllInstitutionIds() external view returns (bytes32[] memory) {
        return _institutionIds;
    }

    function getInstitutionCount() external view returns (uint256) {
        return _institutionIds.length;
    }
}
