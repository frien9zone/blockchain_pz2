// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IUserRegistry} from "../interfaces/IUserRegistry.sol";

/// @title Role registry and provider reputation.
contract GasRegistryBaseline is AccessControl, IUserRegistry {
    bytes32 public constant CLIENT_ROLE = keccak256("CLIENT_ROLE");
    bytes32 public constant PROVIDER_ROLE = keccak256("PROVIDER_ROLE");
    bytes32 public constant ARBITER_ROLE = keccak256("ARBITER_ROLE");
    bytes32 public constant RECORDER_ROLE = keccak256("RECORDER_ROLE");
    uint256 public constant MAX_PAGE = 50;
    enum Kind { None, Client, Provider }
    // Packed into one slot.
    struct Profile { Kind kind; uint256 completed; uint256 failed; }
    mapping(address => Profile) public profiles;
    address[] private accounts;
    error AlreadyRegistered();
    error InvalidKind();
    error InvalidPage();
    error NotProvider();
    event Registered(address indexed account, Kind kind);
    event OutcomeRecorded(address indexed provider, bool success, uint64 completed, uint64 failed);
    /// @notice Set the deployer as administrator.
    constructor() { _grantRole(DEFAULT_ADMIN_ROLE, msg.sender); }
    /// @notice Register once as a client or service provider.
    function register(Kind kind) external {
        if (kind == Kind.None) revert InvalidKind();
        if (profiles[msg.sender].kind != Kind.None) revert AlreadyRegistered();
        profiles[msg.sender].kind = kind;
        accounts.push(msg.sender);
        _grantRole(kind == Kind.Client ? CLIENT_ROLE : PROVIDER_ROLE, msg.sender);
        emit Registered(msg.sender, kind);
    }
    /// @notice True if the account currently has the client role.
    function isClient(address who) external view returns (bool) { return profiles[who].kind == Kind.Client && hasRole(CLIENT_ROLE, who); }
    /// @notice True if the account currently has the provider role.
    function isProvider(address who) external view returns (bool) { return profiles[who].kind == Kind.Provider && hasRole(PROVIDER_ROLE, who); }
    /// @notice True if the account has been appointed arbiter by admin.
    function isArbiter(address who) external view returns (bool) { return hasRole(ARBITER_ROLE, who); }
    /// @notice Record settled deal outcome; only authorized escrow can call.
    function recordOutcome(address provider, bool success) external onlyRole(RECORDER_ROLE) {
        Profile storage p = profiles[provider];
        if (p.kind != Kind.Provider) revert NotProvider();
        if (success) ++p.completed; else ++p.failed;
        emit OutcomeRecorded(provider, success, uint64(p.completed), uint64(p.failed));
    }
    /// @notice Count registered profiles.
    function count() external view returns (uint256) { return accounts.length; }
    /// @notice Read at most 50 addresses; start is zero-based.
    function getPage(uint256 start, uint256 limit) external view returns (address[] memory page) {
        uint256 n = accounts.length;
        if (limit == 0 || limit > MAX_PAGE || start > n) revert InvalidPage();
        uint256 len = n - start < limit ? n - start : limit;
        page = new address[](len);
        for (uint256 i; i < len; ++i) page[i] = accounts[start+i];
    }
}
