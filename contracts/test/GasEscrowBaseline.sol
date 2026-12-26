// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IPaymentToken} from "../interfaces/IPaymentToken.sol";
import {IUserRegistry} from "../interfaces/IUserRegistry.sol";

/// @title Freight service escrow using pull payments.
contract GasEscrowBaseline is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;
    enum State { None, Funded, Delivered, Disputed, Released, Refunded }
    // Slot 1: client + deadline + state. Slot 2: provider + deliveredAt. Slot 3: amount.
    struct Deal {
        address client;
        uint256 deadline;
        State state;
        address provider;
        uint256 deliveredAt;
        uint256 amount;
    }
    IPaymentToken public immutable token;
    IUserRegistry public immutable registry;
    uint256 public constant REVIEW_PERIOD = 2 days;
    uint256 public constant MAX_PAGE = 50;
    bytes32 public constant DELIVER_TYPEHASH = keccak256("Deliver(uint256 dealId,uint256 nonce,uint256 validUntil)");
    mapping(uint256 => Deal) private deals;
    uint256 public dealCount;
    mapping(address => uint256) public credits;
    mapping(address => uint256) public signatureNonces;
    uint256 public lockedTotal;
    uint256 public creditTotal;

    error InvalidAddress();
    error InvalidProvider();
    error InvalidAmount();
    error InvalidDeadline();
    error Unauthorized();
    error UnknownDeal();
    error BadState();
    error DeadlinePassed();
    error TooEarly();
    error InvalidPage();
    error NoCredit();
    error SignatureExpired();
    error BadSignature();
    event DealCreated(uint256 indexed id, address indexed client, address indexed provider, uint128 amount, uint64 deadline);
    event Delivered(uint256 indexed id, address indexed provider, uint64 deliveredAt);
    event Disputed(uint256 indexed id, address indexed opener);
    event Settled(uint256 indexed id, address indexed beneficiary, uint128 amount, State state);
    event DisputeResolved(uint256 indexed id, address indexed arbiter, bool payProvider);
    event Withdrawn(address indexed beneficiary, uint256 amount);
    event MetaDelivery(uint256 indexed id, address indexed provider, address indexed relayer, uint256 nonce);

    /// @notice Configure fixed payment token and registry.
    constructor(address token_, address registry_) EIP712("FreightEscrow","1") {
        if (token_ == address(0) || registry_ == address(0)) revert InvalidAddress();
        token = IPaymentToken(token_);
        registry = IUserRegistry(registry_);
        _grantRole(DEFAULT_ADMIN_ROLE,msg.sender);
    }

    /// @notice Fund a new agreement after approving the exact token amount.
    function createDeal(address provider, uint128 amount, uint64 deadline) external whenNotPaused nonReentrant returns(uint256 id) {
        if (!registry.isClient(msg.sender)) revert Unauthorized();
        if (provider == msg.sender || !registry.isProvider(provider)) revert InvalidProvider();
        if (amount == 0) revert InvalidAmount();
        if (deadline <= block.timestamp) revert InvalidDeadline();
        id = ++dealCount;
        deals[id] = Deal({client:msg.sender,deadline:deadline,state:State.Funded,
                         provider:provider,deliveredAt:0,amount:amount});
        lockedTotal += amount;
        IERC20(address(token)).safeTransferFrom(msg.sender,address(this),amount);
        emit DealCreated(id,msg.sender,provider,amount,deadline);
    }
    /// @notice Read a single agreement.
    function getDeal(uint256 id) external view returns(Deal memory) { return _deal(id); }
    /// @notice Read a bounded page, indexed from one.
    function getPage(uint256 start, uint256 limit) external view returns(Deal[] memory page) {
        if (start == 0 || start > dealCount+1 || limit == 0 || limit > MAX_PAGE) revert InvalidPage();
        uint256 available = dealCount+1-start;
        uint256 len = available < limit ? available : limit;
        page = new Deal[](len);
        for(uint256 i; i < len; ++i) page[i] = deals[start+i];
    }
    /// @notice Provider confirms service completion strictly before deadline.
    function deliver(uint256 id) external whenNotPaused { _deliver(id,msg.sender); }
    /// @notice Relayer submits provider's EIP-712 signature and pays gas; nonce prevents replay.
    function deliverBySig(uint256 id, uint256 validUntil, bytes calldata signature) external whenNotPaused {
        Deal storage d = _deal(id);
        if (block.timestamp > validUntil) revert SignatureExpired();
        uint256 nonce = signatureNonces[d.provider];
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(DELIVER_TYPEHASH,id,nonce,validUntil)));
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest,signature);
        if (err != ECDSA.RecoverError.NoError || recovered != d.provider) revert BadSignature();
        signatureNonces[d.provider] = nonce+1;
        _deliver(id,d.provider);
        emit MetaDelivery(id,d.provider,msg.sender,nonce);
    }
    /// @notice Client accepts delivered service; provider can withdraw separately.
    function approve(uint256 id) external whenNotPaused nonReentrant {
        Deal storage d = _deal(id);
        if (msg.sender != d.client) revert Unauthorized();
        if (d.state != State.Delivered) revert BadState();
        _settle(id,d,true);
    }
    /// @notice Provider claims payment after the two-day review window if not disputed.
    function claimAfterReview(uint256 id) external whenNotPaused nonReentrant {
        Deal storage d = _deal(id);
        if (msg.sender != d.provider) revert Unauthorized();
        if (d.state != State.Delivered) revert BadState();
        if (block.timestamp < uint256(d.deliveredAt)+REVIEW_PERIOD) revert TooEarly();
        _settle(id,d,true);
    }
    /// @notice Client obtains a refund when delivery deadline expires without delivery.
    function refundExpired(uint256 id) external whenNotPaused nonReentrant {
        Deal storage d = _deal(id);
        if (msg.sender != d.client) revert Unauthorized();
        if (d.state != State.Funded) revert BadState();
        if (block.timestamp < d.deadline) revert TooEarly();
        _settle(id,d,false);
    }
    /// @notice Either participant can open a dispute while the deal is active.
    function openDispute(uint256 id) external whenNotPaused {
        Deal storage d = _deal(id);
        if (msg.sender != d.client && msg.sender != d.provider) revert Unauthorized();
        if (d.state != State.Funded && d.state != State.Delivered) revert BadState();
        if (d.state == State.Funded && block.timestamp >= d.deadline) revert DeadlinePassed();
        d.state = State.Disputed;
        emit Disputed(id,msg.sender);
    }
    /// @notice Only a designated arbiter resolves a dispute.
    function resolveDispute(uint256 id, bool payProvider) external virtual whenNotPaused nonReentrant {
        if (!registry.isArbiter(msg.sender)) revert Unauthorized();
        _resolve(id,payProvider);
    }
    /// @notice Pull accrued funds. Withdrawals remain possible even while paused.
    function withdraw() external nonReentrant {
        uint256 amount = credits[msg.sender];
        if (amount == 0) revert NoCredit();
        credits[msg.sender] = 0;
        creditTotal -= amount;
        IERC20(address(token)).safeTransfer(msg.sender,amount);
        emit Withdrawn(msg.sender,amount);
    }
    /// @notice Emergency stop for deal mutations (not accrued withdrawals).
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    /// @notice Resume deal mutations.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }

    function _deal(uint256 id) internal view returns(Deal storage d) {
        d = deals[id];
        if (d.state == State.None) revert UnknownDeal();
    }
    function _deliver(uint256 id,address provider) internal {
        Deal storage d = _deal(id);
        if (provider != d.provider) revert Unauthorized();
        if (d.state != State.Funded) revert BadState();
        if (block.timestamp >= d.deadline) revert DeadlinePassed();
        d.state = State.Delivered;
        d.deliveredAt = uint64(block.timestamp);
        emit Delivered(id,provider,uint64(d.deliveredAt));
    }
    function _resolve(uint256 id,bool payProvider) internal {
        Deal storage d = _deal(id);
        if (d.state != State.Disputed) revert BadState();
        _settle(id,d,payProvider);
        emit DisputeResolved(id,msg.sender,payProvider);
    }
    function _settle(uint256 id,Deal storage d,bool payProvider) internal {
        address beneficiary = payProvider ? d.provider : d.client;
        uint128 amount = uint128(d.amount);
        d.state = payProvider ? State.Released : State.Refunded;
        lockedTotal -= amount;
        credits[beneficiary] += amount;
        creditTotal += amount;
        emit Settled(id,beneficiary,amount,d.state);
        // All escrow state is updated before the trusted registry call.
        registry.recordOutcome(d.provider,payProvider);
    }
}
