// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./GradeRegistryUpgradeable.sol";

/**
 * @title GradeRegistryV2Mock
 * @notice Demonstrates safe UUPS upgradeability: introduces a new academic policy parameter
 *         (passingScoreScaled) while preserving all existing courses, Merkle roots, and ZK commitments.
 */
contract GradeRegistryV2Mock is GradeRegistryUpgradeable {
    uint16 public passingScoreScaled;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor(address trustedForwarder) GradeRegistryUpgradeable(trustedForwarder) {}

    function setPassingScore(uint16 newPassingScore) external onlyRole(SCHOOL_ADMIN_ROLE) {
        if (newPassingScore > MAX_SCORE_SCALED) revert InvalidScore(newPassingScore);
        passingScoreScaled = newPassingScore;
    }

    function version() external pure override returns (string memory) {
        return "2.0.0";
    }
}
