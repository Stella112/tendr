// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TendrMandates} from "../src/TendrMandates.sol";

contract Token is ERC20 {
    constructor() ERC20("cNGN test", "cNGN") { _mint(msg.sender, 1e12); }
    function decimals() public pure override returns (uint8) { return 6; }
}

contract TendrMandatesTest is Test {
    TendrMandates c;
    Token t;
    address wallet = makeAddr("ownerAltanaWallet");
    address garage = makeAddr("garage");
    address other = makeAddr("unlisted");
    uint256 id;

    function setUp() public {
        c = new TendrMandates();
        vm.prank(wallet); t = new Token();
        address[] memory p = new address[](1); p[0] = garage;
        vm.startPrank(wallet);
        id = c.createMandate(IERC20(address(t)), 100e6, 250e6, 1 days, uint64(block.timestamp + 7 days), p);
        t.approve(address(c), 1_000e6);
        vm.stopPrank();
    }

    function _pay(address payee, uint256 amt, bytes32 r) internal { vm.prank(wallet); c.pay(id, payee, amt, r); }

    function test_happyPath() public {
        _pay(garage, 60e6, "r1");
        assertEq(t.balanceOf(garage), 60e6);
        assertEq(c.remainingInPeriod(id), 190e6);
    }
    function test_wrongCaller() public {
        vm.prank(other); vm.expectRevert(TendrMandates.NotWallet.selector); c.pay(id, garage, 1e6, "r");
    }
    function test_unlistedPayee() public { vm.prank(wallet); vm.expectRevert(TendrMandates.PayeeNotAllowed.selector); c.pay(id, other, 1e6, "r"); }
    function test_removedPayee() public {
        vm.prank(wallet); c.removePayee(id, garage);
        vm.prank(wallet); vm.expectRevert(TendrMandates.PayeeNotAllowed.selector); c.pay(id, garage, 1e6, "r");
    }
    function test_overPerPaymentCap() public { vm.prank(wallet); vm.expectRevert(TendrMandates.OverPerPaymentCap.selector); c.pay(id, garage, 100e6 + 1, "r"); }
    function test_overPeriodCap() public {
        _pay(garage, 100e6, "a"); _pay(garage, 100e6, "b");
        vm.prank(wallet); vm.expectRevert(TendrMandates.OverPeriodCap.selector); c.pay(id, garage, 50e6 + 1, "c");
    }
    function test_periodRolls() public {
        _pay(garage, 100e6, "a"); _pay(garage, 100e6, "b");
        vm.warp(block.timestamp + 1 days);
        _pay(garage, 100e6, "c");
        assertEq(c.remainingInPeriod(id), 150e6);
    }
    function test_paused() public {
        vm.prank(wallet); c.setPaused(id, true);
        vm.prank(wallet); vm.expectRevert(TendrMandates.MandatePaused.selector); c.pay(id, garage, 1e6, "r");
    }
    function test_revoked() public {
        vm.prank(wallet); c.revoke(id);
        vm.prank(wallet); vm.expectRevert(TendrMandates.MandateRevoked.selector); c.pay(id, garage, 1e6, "r");
    }
    function test_expired() public {
        vm.warp(block.timestamp + 7 days);
        vm.prank(wallet); vm.expectRevert(TendrMandates.MandateExpired.selector); c.pay(id, garage, 1e6, "r");
    }
    function test_replaySameMandate() public {
        _pay(garage, 1e6, "r");
        vm.prank(wallet); vm.expectRevert(TendrMandates.RequestReplayed.selector); c.pay(id, garage, 1e6, "r");
    }
    function test_replayOnAnotherMandate() public {
        address[] memory p = new address[](1); p[0] = garage;
        vm.prank(wallet); uint256 id2 = c.createMandate(IERC20(address(t)), 100e6, 250e6, 1 days, uint64(block.timestamp + 7 days), p);
        _pay(garage, 1e6, "r");
        vm.prank(wallet); vm.expectRevert(TendrMandates.RequestReplayed.selector); c.pay(id2, garage, 1e6, "r");
    }
    function test_otherWalletCannotManage() public {
        vm.prank(other); vm.expectRevert(TendrMandates.NotWallet.selector); c.addPayee(id, other);
        vm.prank(other); vm.expectRevert(TendrMandates.NotWallet.selector); c.revoke(id);
    }
    function test_badConfig() public {
        address[] memory p;
        vm.expectRevert(TendrMandates.BadConfig.selector); c.createMandate(IERC20(address(t)), 10, 5, 1 days, uint64(block.timestamp + 1), p);
        vm.expectRevert(TendrMandates.BadConfig.selector); c.createMandate(IERC20(address(t)), 10, 10, 1 days, uint64(block.timestamp), p);
    }
    function test_neverHoldsFunds() public {
        _pay(garage, 60e6, "r1");
        assertEq(t.balanceOf(address(c)), 0);
    }
    function testFuzz_neverExceedsPeriodCap(uint96[5] memory amts) public {
        uint256 paid;
        for (uint256 i; i < 5; ++i) {
            uint256 a = bound(amts[i], 1, 100e6);
            vm.prank(wallet);
            try c.pay(id, garage, a, bytes32(i)) { paid += a; } catch {}
        }
        assertLe(paid, 250e6);
        assertEq(t.balanceOf(garage), paid);
    }
}
