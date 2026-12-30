// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title NaiveGradeStorage
 * @notice Baseline contract representing typical naive on-chain grade storage
 *         and naive boolean-mapping revocation, used strictly for quantitative
 *         Gas Benchmark comparisons against VeriGrade's Merkle Tree & Bitmap architecture.
 */
contract NaiveGradeStorage {
    struct NaiveGrade {
        string studentId;
        string courseCode;
        uint16 scoreScaled;
        uint64 updatedAt;
    }

    mapping(bytes32 => NaiveGrade) public grades;
    mapping(uint256 => bool) public naiveRevoked;

    // Method A: 1 transaction per student (naive CRUD)
    function submitSingleGrade(
        string calldata studentId,
        string calldata courseCode,
        uint16 scoreScaled
    ) external {
        bytes32 key = keccak256(abi.encodePacked(studentId, courseCode));
        grades[key] = NaiveGrade({
            studentId: studentId,
            courseCode: courseCode,
            scoreScaled: scoreScaled,
            updatedAt: uint64(block.timestamp)
        });
    }

    // Method B: Batch struct storage on-chain (still O(N) storage slots)
    function submitBatchGrades(
        string[] calldata studentIds,
        string calldata courseCode,
        uint16[] calldata scoresScaled
    ) external {
        require(studentIds.length == scoresScaled.length, "Length mismatch");
        for (uint256 i = 0; i < studentIds.length; i++) {
            bytes32 key = keccak256(abi.encodePacked(studentIds[i], courseCode));
            grades[key] = NaiveGrade({
                studentId: studentIds[i],
                courseCode: courseCode,
                scoreScaled: scoresScaled[i],
                updatedAt: uint64(block.timestamp)
            });
        }
    }

    // Baseline naive revocation: 1 storage slot per revoked credential
    function batchRevokeNaive(uint256[] calldata docIndices) external {
        for (uint256 i = 0; i < docIndices.length; i++) {
            naiveRevoked[docIndices[i]] = true;
        }
    }
}
