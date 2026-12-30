// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/metatx/ERC2771Forwarder.sol";

/**
 * @title EduForwarder
 * @notice ERC-2771 Trusted Forwarder enabling EIP-712 Gasless Meta-Transactions.
 *         Lecturers and Deans sign structured EIP-712 messages with 0 ETH in their wallets;
 *         the university Relayer sponsors gas and submits the signed request on-chain.
 */
contract EduForwarder is ERC2771Forwarder {
    constructor() ERC2771Forwarder("VeriGradeForwarder") {}
}
