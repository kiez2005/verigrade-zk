import { expect } from "chai";
import { ethers, upgrades } from "hardhat";

describe("VeriGrade ZK — UUPS Proxy Upgradeability (ERC-1967 / ERC-1822)", function () {
  it("upgrades GradeRegistryUpgradeable V1 -> V2 while preserving all storage state", async function () {
    const [admin, attacker, lecturer] = await ethers.getSigners();

    const InstitutionRegistry = await ethers.getContractFactory("InstitutionRegistry");
    const institutionRegistry = await InstitutionRegistry.deploy(admin.address);
    await institutionRegistry.waitForDeployment();

    const EduForwarder = await ethers.getContractFactory("EduForwarder");
    const forwarder = await EduForwarder.deploy();
    await forwarder.waitForDeployment();

    const Groth16Verifier = await ethers.getContractFactory("Groth16Verifier");
    const zkVerifier = await Groth16Verifier.deploy();
    await zkVerifier.waitForDeployment();

    const V1 = await ethers.getContractFactory("GradeRegistryUpgradeable");
    const proxy = await upgrades.deployProxy(
      V1,
      [admin.address, await institutionRegistry.getAddress(), await zkVerifier.getAddress()],
      {
        kind: "uups",
        constructorArgs: [await forwarder.getAddress()],
        unsafeAllow: ["constructor"],
      }
    );
    await proxy.waitForDeployment();
    const proxyAddr = await proxy.getAddress();

    expect(await proxy.version()).to.equal("1.0.0");

    // Write state in V1
    await institutionRegistry
      .connect(admin)
      .registerInstitution("UIT", "UIT VNUHCM", "uit.edu.vn", "did:web:uit.edu.vn", admin.address);
    const uitId = ethers.keccak256(ethers.toUtf8Bytes("UIT"));
    await proxy.connect(admin).createCourse(uitId, "2025-HK1", "NT547", "Blockchain", lecturer.address);
    const courseKey = await proxy.computeCourseKey(uitId, "2025-HK1", "NT547");
    const root = ethers.id("merkle-root-v1");
    await proxy.connect(admin).anchorCourseGrades(courseKey, root, ethers.id("pdf"), "cid-1", 42);
    const studentHash = ethers.id("22520001");
    await proxy.connect(admin).setGpaCommitment(uitId, studentHash, 123456789n);
    await proxy.connect(admin).revokeDocumentIndex(77);

    // Non-admin cannot upgrade
    const V2Attacker = await ethers.getContractFactory("GradeRegistryV2Mock", attacker);
    const v2Impl = await V2Attacker.deploy(await forwarder.getAddress());
    await v2Impl.waitForDeployment();
    await expect(proxy.connect(attacker).upgradeToAndCall(await v2Impl.getAddress(), "0x")).to.be.reverted;

    // Authorized upgrade V1 -> V2
    const V2 = await ethers.getContractFactory("GradeRegistryV2Mock");
    const upgraded = await upgrades.upgradeProxy(proxyAddr, V2, {
      constructorArgs: [await forwarder.getAddress()],
      unsafeAllow: ["constructor"],
    });

    expect(await upgraded.getAddress()).to.equal(proxyAddr);
    expect(await upgraded.version()).to.equal("2.0.0");

    // Verify all V1 state is preserved after upgrade!
    const courseAfter = await upgraded.getCourse(courseKey);
    expect(courseAfter.merkleRoot).to.equal(root);
    expect(courseAfter.studentCount).to.equal(42);
    expect(await upgraded.gpaCommitments(uitId, studentHash)).to.equal(123456789n);
    expect(await upgraded.isDocumentRevoked(77)).to.be.true;

    // Test new V2 functionality
    await upgraded.connect(admin).setPassingScore(500);
    expect(await upgraded.passingScoreScaled()).to.equal(500);
  });
});
