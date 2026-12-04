// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title tendr mandates (C1)
/// @notice Pays only allowlisted payees, inside per-payment and period caps, before expiry.
/// The caller is the owner's Altana wallet (the agent acts through a session key that may only call `pay`).
/// Tokens never sit here: `pay` pulls from the wallet against an approval the owner sets.
/// No upgradeability, no admin, no fee.
contract TendrMandates {
    using SafeERC20 for IERC20;

    struct Mandate {
        address wallet;
        IERC20 token;
        uint128 perPaymentCap;
        uint128 periodCap;
        uint64 periodLength;
        uint64 expiry;
        uint64 periodStart;
        uint128 spentInPeriod;
        bool paused;
        bool revoked;
    }

    uint256 public mandateCount;
    mapping(uint256 => Mandate) public mandates;
    mapping(uint256 => mapping(address => bool)) public isPayee;
    mapping(bytes32 => bool) public requestUsed;

    event MandateCreated(uint256 indexed id, address indexed wallet, address token, uint128 perPaymentCap, uint128 periodCap, uint64 periodLength, uint64 expiry);
    event PayeeSet(uint256 indexed id, address indexed payee, bool allowed);
    event CapsSet(uint256 indexed id, uint128 perPaymentCap, uint128 periodCap, uint64 periodLength);
    event Paused(uint256 indexed id, bool paused);
    event Revoked(uint256 indexed id);
    event Paid(uint256 indexed id, address indexed payee, uint256 amount, bytes32 indexed requestId);

    error NotWallet();
    error UnknownMandate();
    error MandateRevoked();
    error MandatePaused();
    error MandateExpired();
    error PayeeNotAllowed();
    error OverPerPaymentCap();
    error OverPeriodCap();
    error RequestReplayed();
    error ZeroAmount();
    error BadConfig();

    modifier onlyWallet(uint256 id) {
        if (mandates[id].wallet == address(0)) revert UnknownMandate();
        if (msg.sender != mandates[id].wallet) revert NotWallet();
        _;
    }

    function createMandate(
        IERC20 token,
        uint128 perPaymentCap,
        uint128 periodCap,
        uint64 periodLength,
        uint64 expiry,
        address[] calldata payees
    ) external returns (uint256 id) {
        if (address(token) == address(0) || perPaymentCap == 0 || periodCap < perPaymentCap || periodLength == 0 || expiry <= block.timestamp) revert BadConfig();
        id = ++mandateCount;
        mandates[id] = Mandate(msg.sender, token, perPaymentCap, periodCap, periodLength, expiry, uint64(block.timestamp), 0, false, false);
        emit MandateCreated(id, msg.sender, address(token), perPaymentCap, periodCap, periodLength, expiry);
        for (uint256 i; i < payees.length; ++i) _setPayee(id, payees[i], true);
    }

    function addPayee(uint256 id, address payee) external onlyWallet(id) { _setPayee(id, payee, true); }
    function removePayee(uint256 id, address payee) external onlyWallet(id) { _setPayee(id, payee, false); }

    function setCaps(uint256 id, uint128 perPaymentCap, uint128 periodCap, uint64 periodLength) external onlyWallet(id) {
        if (perPaymentCap == 0 || periodCap < perPaymentCap || periodLength == 0) revert BadConfig();
        Mandate storage m = mandates[id];
        (m.perPaymentCap, m.periodCap, m.periodLength) = (perPaymentCap, periodCap, periodLength);
        emit CapsSet(id, perPaymentCap, periodCap, periodLength);
    }

    function setPaused(uint256 id, bool paused) external onlyWallet(id) {
        mandates[id].paused = paused;
        emit Paused(id, paused);
    }

    function revoke(uint256 id) external onlyWallet(id) {
        mandates[id].revoked = true;
        emit Revoked(id);
    }

    /// @notice Pay an allowlisted payee from the mandate wallet. `requestId` makes each request payable once.
    function pay(uint256 id, address payee, uint256 amount, bytes32 requestId) external onlyWallet(id) {
        Mandate storage m = mandates[id];
        if (m.revoked) revert MandateRevoked();
        if (m.paused) revert MandatePaused();
        if (block.timestamp >= m.expiry) revert MandateExpired();
        if (!isPayee[id][payee]) revert PayeeNotAllowed();
        if (amount == 0) revert ZeroAmount();
        if (amount > m.perPaymentCap) revert OverPerPaymentCap();
        if (requestUsed[requestId]) revert RequestReplayed();
        _roll(m);
        if (m.spentInPeriod + amount > m.periodCap) revert OverPeriodCap();
        m.spentInPeriod += uint128(amount);
        requestUsed[requestId] = true;
        emit Paid(id, payee, amount, requestId);
        m.token.safeTransferFrom(m.wallet, payee, amount);
    }

    /// @notice Amount still payable in the current period (0 if revoked, paused or expired).
    function remainingInPeriod(uint256 id) external view returns (uint256) {
        Mandate memory m = mandates[id];
        if (m.revoked || m.paused || block.timestamp >= m.expiry) return 0;
        uint256 spent = block.timestamp >= m.periodStart + m.periodLength ? 0 : m.spentInPeriod;
        return m.periodCap - spent;
    }

    function _roll(Mandate storage m) private {
        if (block.timestamp >= m.periodStart + m.periodLength) {
            uint64 elapsed = uint64(block.timestamp) - m.periodStart;
            m.periodStart += (elapsed / m.periodLength) * m.periodLength;
            m.spentInPeriod = 0;
        }
    }

    function _setPayee(uint256 id, address payee, bool allowed) private {
        if (payee == address(0)) revert BadConfig();
        isPayee[id][payee] = allowed;
        emit PayeeSet(id, payee, allowed);
    }
}
