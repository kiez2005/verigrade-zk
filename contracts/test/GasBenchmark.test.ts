import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import fs from "node:fs";
import path from "node:path";
import { computeGradeLeaf, SimpleMerkleTree } from "./helpers";

describe("VeriGrade ZK — Quantitative Gas Optimization Benchmark", function () {
  this.timeout(120000);

  it("benchmarks Naive vs Batch Struct vs Merkle Root Anchoring & Naive vs Bitmap Revocation", async function () {
    const [admin, lecturer] = await ethers.getSigners();

    const Naive = await ethers.getContractFactory("NaiveGradeStorage");
    const naive = await Naive.deploy();
    await naive.waitForDeployment();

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

    const sizes = [10, 50, 100];
    const gradeResults: Array<{
      students: number;
      naiveSingleGas: number;
      naiveBatchGas: number;
      merkleAnchorGas: number;
      savingsVsSinglePct: number;
      savingsVsBatchPct: number;
    }> = [];

    for (const n of sizes) {
      const courseCode = `BENCH${n}`;
      await gradeRegistry
        .connect(admin)
        .createCourse(uitId, "2025-HK1", courseCode, `Benchmark ${n}`, lecturer.address);
      const courseKey = await gradeRegistry.computeCourseKey(uitId, "2025-HK1", courseCode);

      const ids: string[] = [];
      const scores: number[] = [];
      const leaves: string[] = [];

      // Method A: Naive 1 tx per student
      let singleTotalGas = 0n;
      for (let i = 0; i < n; i++) {
        const sid = `SV${n}_${i.toString().padStart(4, "0")}`;
        const score = 700 + (i % 300);
        ids.push(sid);
        scores.push(score);
        leaves.push(
          computeGradeLeaf({
            studentIdHash: ethers.keccak256(ethers.toUtf8Bytes(sid)),
            courseKey,
            scoreScaled: score,
            salt: ethers.id(`salt-${n}-${i}`),
          })
        );
        const tx = await naive.submitSingleGrade(sid, `${courseCode}_A`, score);
        const rc = await tx.wait();
        singleTotalGas += rc!.gasUsed;
      }

      // Method B: Naive batch struct array
      const txBatch = await naive.submitBatchGrades(ids, `${courseCode}_B`, scores);
      const rcBatch = await txBatch.wait();
      const batchGas = rcBatch!.gasUsed;

      // Method C: VeriGrade Merkle Tree Batch Anchoring (O(1) gas!)
      const tree = new SimpleMerkleTree(leaves);
      const txMerkle = await gradeRegistry
        .connect(lecturer)
        .anchorCourseGrades(
          courseKey,
          tree.root,
          ethers.sha256(ethers.toUtf8Bytes(`pdf-${n}`)),
          "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
          n
        );
      const rcMerkle = await txMerkle.wait();
      const merkleGas = rcMerkle!.gasUsed;

      const savingsVsSinglePct = Number(
        (((Number(singleTotalGas) - Number(merkleGas)) / Number(singleTotalGas)) * 100).toFixed(2)
      );
      const savingsVsBatchPct = Number(
        (((Number(batchGas) - Number(merkleGas)) / Number(batchGas)) * 100).toFixed(2)
      );

      gradeResults.push({
        students: n,
        naiveSingleGas: Number(singleTotalGas),
        naiveBatchGas: Number(batchGas),
        merkleAnchorGas: Number(merkleGas),
        savingsVsSinglePct,
        savingsVsBatchPct,
      });

      expect(savingsVsSinglePct).to.be.greaterThan(n >= 50 ? 95 : 80);
    }

    // Revocation benchmark: 50 and 100 credentials (Naive bool mapping vs On-chain Bitmap)
    const revSizes = [50, 100];
    const revocationResults: Array<{
      count: number;
      naiveMappingGas: number;
      bitmapGas: number;
      savingsPct: number;
    }> = [];

    let offset = 1000;
    for (const count of revSizes) {
      const indices = Array.from({ length: count }, (_, i) => offset + i);
      offset += 1000;

      const txNaiveRev = await naive.batchRevokeNaive(indices);
      const rcNaiveRev = await txNaiveRev.wait();

      const txBitmapRev = await gradeRegistry.connect(admin).batchRevokeDocumentIndices(indices);
      const rcBitmapRev = await txBitmapRev.wait();

      const naiveGas = Number(rcNaiveRev!.gasUsed);
      const bitmapGas = Number(rcBitmapRev!.gasUsed);
      const savingsPct = Number((((naiveGas - bitmapGas) / naiveGas) * 100).toFixed(2));

      revocationResults.push({
        count,
        naiveMappingGas: naiveGas,
        bitmapGas,
        savingsPct,
      });

      expect(savingsPct).to.be.greaterThan(70);
    }

    console.log("\n=== GAS BENCHMARK: GRADE ANCHORING (Naive vs Batch vs Merkle Root) ===");
    console.table(gradeResults);
    console.log("\n=== GAS BENCHMARK: REVOCATION (Naive Bool Mapping vs On-Chain Bitmap) ===");
    console.table(revocationResults);

    // Export real benchmark data for Frontend interactive chart & report!
    const outDir = path.resolve(__dirname, "../../frontend/src/data");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "gasBenchmark.json"),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          gradeAnchoring: gradeResults,
          revocation: revocationResults,
        },
        null,
        2
      )
    );
  });
});
