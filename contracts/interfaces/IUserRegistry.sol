// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
/// @notice Restricted interface used by the escrow.
interface IUserRegistry {
    function isClient(address account) external view returns (bool);
    function isProvider(address account) external view returns (bool);
    function isArbiter(address account) external view returns (bool);
    function recordOutcome(address provider, bool success) external;
}
