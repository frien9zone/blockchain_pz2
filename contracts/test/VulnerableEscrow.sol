// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {Escrow} from "../Escrow.sol";
/// @notice Intentionally vulnerable teaching-only copy. NEVER deploy to a public chain.
contract VulnerableEscrow is Escrow {
    constructor(address t,address r) Escrow(t,r) {}
    // Deliberately missing the isArbiter check.
    function resolveDispute(uint256 id,bool payProvider) external override whenNotPaused nonReentrant {
        _resolve(id,payProvider);
    }
}
