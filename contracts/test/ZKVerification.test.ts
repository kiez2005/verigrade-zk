import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import path from "node:path";
import * as snarkjs from "snarkjs";
import { buildPoseidon } from "circomlibjs";

describe("VeriGrade ZK — On-Chain Groth16 Zero-Knowledge GPA Threshold Proof", function () {
  this.timeout(60000);

  const wasmPath = path.resolve(__dirname, "../../zk/build/gpa_threshold_js/gpa_threshold.wasm");
  const zkeyPath = path.resolve(__dirname, "../../zk/build/gpa_threshold_final.zkey");

  async function generateSolidityProof(gpa: bigint, salt: bigint, threshold: bigint, commitment: string) {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        gpa: gpa.toString(),
        salt: salt.toString(),
        threshold: threshold.toString(),
        commitment,
      },
      wasmPath,
      zkeyPath
    );

    const calldataStr = await snarkjs.groth16.exportSolidityCallData(proof, publicSignals);
    const [pA, pB, pC, pubSignals] = JSON.parse(`[${calldataStr}]`);
    return { pA, pB, pC, pubSignals };
  }

  it("proves GPA 3.68 >= 3.20 on-chain without revealing GPA, and rejects forged thresholds", async function () {
    const [admin] = await ethers.getSigners();
    const poseidon = await buildPoseidon("bn128");

    const InstitutionRegistry = await ethers.getContractFactory("InstitutionRegistry");
    const institutionRegistry = await InstitutionRegistry.deploy(admin.address);
    await institutionRegistry.waitForDeployment();

    const EduForwarder = await ethers.getContractFactory("EduForwarder");
    const forwarder = await EduForwarder.deploy();
    await forwarder.waitForDeployment();

    const Groth16Verifier = await ethers.getContractFactory("Groth16Verifier");
    const zkVerifier = await Groth16Verifier.deploy();
    await zkVerifier.waitForDeployment();

    const GradeRegistry = await ethers.getContractFactory("GradeRegistryUpgradeable");
    const gradeRegistry = await upgrades.deployProxy(
      GradeRegistry,
      [admin.address, await institutionRegistry.getAddress(), await zkVerifier.getAddress()],
      {
        kind: "uups",
        constructorArgs: [await forwarder.getAddress()],
        unsafeAllow: ["constructor"],
      }
    );
    await gradeRegistry.waitForDeployment();

    await institutionRegistry
      .connect(admin)
      .registerInstitution("UIT", "UIT VNUHCM", "uit.edu.vn", "did:web:uit.edu.vn", admin.address);
    const uitId = ethers.keccak256(ethers.toUtf8Bytes("UIT"));
    const studentHash = ethers.keccak256(ethers.toUtf8Bytes("22520001"));

    // University anchors Poseidon(368, salt) on-chain
    const actualGpa = 368n; // 3.68
    const salt = 4242424242424242424242n;
    const commitmentStr = poseidon.F.toString(poseidon([actualGpa, salt]));
    await gradeRegistry.connect(admin).setGpaCommitment(uitId, studentHash, BigInt(commitmentStr));

    // 1. Valid proof: GPA 3.68 >= 3.20
    const validProof = await generateSolidityProof(actualGpa, salt, 320n, commitmentStr);
    const [isValid, anchoredCommitment] = await gradeRegistry.verifyGpaThresholdZK(
      uitId,
      studentHash,
      320n,
      validProof.pA,
      validProof.pB,
      validProof.pC
    );
    expect(isValid).to.be.true;
    expect(anchoredCommitment).to.equal(BigInt(commitmentStr));

    // Measure on-chain verification gas (estimated for report!)
    const zkGas = await gradeRegistry.verifyGpaThresholdZK.estimateGas(
      uitId,
      studentHash,
      320n,
      validProof.pA,
      validProof.pB,
      validProof.pC
    );
    console.log(`    [ZK Benchmark] On-chain Groth16 verifyGpaThresholdZK gas: ${zkGas.toString()}`);

    // 2. Boundary proof: GPA 3.68 >= 3.68
    const boundaryProof = await generateSolidityProof(actualGpa, salt, 368n, commitmentStr);
    const [isBoundaryValid] = await gradeRegistry.verifyGpaThresholdZK(
      uitId,
      studentHash,
      368n,
      boundaryProof.pA,
      boundaryProof.pB,
      boundaryProof.pC
    );
    expect(isBoundaryValid).to.be.true;

    // 3. Replay proof against higher threshold (3.50) -> MUST return false on-chain!
    const [isTamperedValid] = await gradeRegistry.verifyGpaThresholdZK(
      uitId,
      studentHash,
      350n,
      validProof.pA,
      validProof.pB,
      validProof.pC
    );
    expect(isTamperedValid).to.be.false;

    // 4. Unregistered student -> returns (false, 0)
    const unknownStudent = ethers.keccak256(ethers.toUtf8Bytes("99999999"));
    const [isUnknownValid, unknownComm] = await gradeRegistry.verifyGpaThresholdZK(
      uitId,
      unknownStudent,
      320n,
      validProof.pA,
      validProof.pB,
      validProof.pC
    );
    expect(isUnknownValid).to.be.false;
    expect(unknownComm).to.equal(0n);

    // 5. Trying to generate a false proof (GPA 3.68 >= 3.80) MUST fail witness constraint
    let witnessFailed = false;
    try {
      await generateSolidityProof(actualGpa, salt, 380n, commitmentStr);
    } catch {
      witnessFailed = true;
    }
    expect(witnessFailed).to.be.true;
  });
});
