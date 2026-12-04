// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TendrMandates} from "../src/TendrMandates.sol";

contract Tok is ERC20 { constructor() ERC20("cNGN test", "cNGN") { _mint(msg.sender, 1e15); } }

contract ProjectsTest is Test {
    TendrMandates c; Tok t;
    address wallet = makeAddr("wallet");
    address contractor = makeAddr("contractor");
    uint256 verifierPk = 0xA11CE; address verifier;
    uint256 strangerPk = 0xB0B;
    uint256 id;

    function setUp() public {
        verifier = vm.addr(verifierPk);
        c = new TendrMandates();
        vm.startPrank(wallet);
        t = new Tok();
        uint256[] memory a = new uint256[](2); a[0] = 100e6; a[1] = 200e6;
        id = c.createProject(IERC20(address(t)), contractor, verifier, a, uint64(block.timestamp + 30 days));
        t.approve(address(c), 300e6);
        vm.stopPrank();
    }

    function _sig(uint256 pk, uint256 pid, uint256 stage) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, c.stageDigest(pid, stage));
        return abi.encodePacked(r, s, v);
    }
    function _release(uint256 stage, bytes memory sig) internal { vm.prank(wallet); c.releaseStage(id, stage, sig); }

    function test_twoStagesHappyPath() public {
        _release(0, _sig(verifierPk, id, 0));
        _release(1, _sig(verifierPk, id, 1));
        assertEq(t.balanceOf(contractor), 300e6);
        assertEq(t.balanceOf(address(c)), 0);
    }
    function test_doubleRelease() public {
        bytes memory s0 = _sig(verifierPk, id, 0);
        _release(0, s0);
        vm.prank(wallet); vm.expectRevert(TendrMandates.NotNextStage.selector); c.releaseStage(id, 0, s0);
    }
    function test_noStagesLeft() public {
        _release(0, _sig(verifierPk, id, 0)); _release(1, _sig(verifierPk, id, 1));
        vm.prank(wallet); vm.expectRevert(TendrMandates.NoStagesLeft.selector); c.releaseStage(id, 2, "");
    }
    function test_outOfOrder() public {
        bytes memory sg = _sig(verifierPk, id, 1); vm.prank(wallet); vm.expectRevert(TendrMandates.NotNextStage.selector); c.releaseStage(id, 1, sg);
    }
    function test_wrongSigner() public {
        bytes memory sg = _sig(strangerPk, id, 0); vm.prank(wallet); vm.expectRevert(TendrMandates.WrongSigner.selector); c.releaseStage(id, 0, sg);
    }
    function test_wrongCaller() public {
        bytes memory s0 = _sig(verifierPk, id, 0);
        vm.prank(contractor); vm.expectRevert(TendrMandates.NotProjectWallet.selector); c.releaseStage(id, 0, s0);
    }
    function test_signatureForOtherStageRejected() public {
        bytes memory sg = _sig(verifierPk, id, 1); vm.prank(wallet); vm.expectRevert(TendrMandates.WrongSigner.selector); c.releaseStage(id, 0, sg);
    }
    function test_replayOnAnotherProject() public {
        uint256[] memory a = new uint256[](2); a[0] = 100e6; a[1] = 200e6;
        vm.prank(wallet); uint256 id2 = c.createProject(IERC20(address(t)), contractor, verifier, a, uint64(block.timestamp + 30 days));
        bytes memory s0 = _sig(verifierPk, id, 0);
        vm.prank(wallet); vm.expectRevert(TendrMandates.WrongSigner.selector); c.releaseStage(id2, 0, s0);
    }
    function test_onlyContractorReceives() public {
        _release(0, _sig(verifierPk, id, 0));
        assertEq(t.balanceOf(contractor), 100e6);
        assertEq(t.balanceOf(verifier), 0);
    }
    function test_held() public {
        vm.prank(wallet); c.setHold(id, true);
        bytes memory sg = _sig(verifierPk, id, 0); vm.prank(wallet); vm.expectRevert(TendrMandates.ProjectHeldErr.selector); c.releaseStage(id, 0, sg);
        vm.prank(wallet); c.setHold(id, false);
        _release(0, _sig(verifierPk, id, 0));
    }
    function test_revoked() public {
        vm.prank(wallet); c.revokeProject(id);
        bytes memory sg = _sig(verifierPk, id, 0); vm.prank(wallet); vm.expectRevert(TendrMandates.ProjectRevokedErr.selector); c.releaseStage(id, 0, sg);
    }
    function test_expired() public {
        vm.warp(block.timestamp + 30 days);
        bytes memory sg = _sig(verifierPk, id, 0); vm.prank(wallet); vm.expectRevert(TendrMandates.ProjectExpired.selector); c.releaseStage(id, 0, sg);
    }
    function test_badProjectConfig() public {
        uint256[] memory one = new uint256[](1); one[0] = 1;
        vm.expectRevert(TendrMandates.BadConfig.selector); c.createProject(IERC20(address(t)), contractor, verifier, one, uint64(block.timestamp + 1));
        uint256[] memory a = new uint256[](2); a[0] = 1; a[1] = 1;
        vm.expectRevert(TendrMandates.BadConfig.selector); c.createProject(IERC20(address(t)), contractor, contractor, a, uint64(block.timestamp + 1));
    }
    function test_otherWalletCannotHoldOrRevoke() public {
        vm.prank(contractor); vm.expectRevert(TendrMandates.NotProjectWallet.selector); c.setHold(id, true);
        vm.prank(contractor); vm.expectRevert(TendrMandates.NotProjectWallet.selector); c.revokeProject(id);
    }
}
