import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { computeGradeLeaf, SimpleMerkleTree, signForwardRequest } from "./helpers";

describe("VeriGrade ZK — Core Smart Contracts, Gasless EIP-712, Multi-Approval & SBT", function () {
  async function deployFixture() {
    const [ministryAdmin, schoolAdmin, dean, relayer, student1, student2, attacker] =
      await ethers.getSigners();

    // Create a truly 0-ETH wallet for Gasless Lecturer demonstration!
    const zeroEthLecturer = ethers.Wallet.createRandom();

    const InstitutionRegistry = await ethers.getContractFactory("InstitutionRegistry");
    const institutionRegistry = await InstitutionRegistry.deploy(ministryAdmin.address);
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
      [
        schoolAdmin.address,
        await institutionRegistry.getAddress(),
        await zkVerifier.getAddress(),
      ],
      {
        kind: "uups",
        constructorArgs: [await forwarder.getAddress()],
        unsafeAllow: ["constructor"],
      }
    );
    await gradeRegistry.waitForDeployment();

    const SBT = await ethers.getContractFactory("AcademicCredentialSBT");
    const sbt = await SBT.deploy(schoolAdmin.address, await forwarder.getAddress());
    await sbt.waitForDeployment();

    // Register 2 universities (Multi-Institution Consortium)
    await institutionRegistry
      .connect(ministryAdmin)
      .registerInstitution(
        "UIT",
        "University of Information Technology - VNUHCM",
        "uit.edu.vn",
        "did:web:uit.edu.vn",
        schoolAdmin.address
      );
    await institutionRegistry
      .connect(ministryAdmin)
      .registerInstitution(
        "HUST",
        "Hanoi University of Science and Technology",
        "hust.edu.vn",
        "did:web:hust.edu.vn",
        schoolAdmin.address
      );

    const uitId = ethers.keccak256(ethers.toUtf8Bytes("UIT"));
    const hustId = ethers.keccak256(ethers.toUtf8Bytes("HUST"));

    // Grant DEAN_ROLE and LECTURER_ROLE
    const DEAN_ROLE = await gradeRegistry.DEAN_ROLE();
    const LECTURER_ROLE = await gradeRegistry.LECTURER_ROLE();
    await gradeRegistry.connect(schoolAdmin).grantRole(DEAN_ROLE, dean.address);
    await gradeRegistry.connect(schoolAdmin).grantRole(LECTURER_ROLE, zeroEthLecturer.address);

    return {
      ministryAdmin,
      schoolAdmin,
      dean,
      relayer,
      student1,
      student2,
      attacker,
      zeroEthLecturer,
      institutionRegistry,
      forwarder,
      zkVerifier,
      gradeRegistry,
      sbt,
      uitId,
      hustId,
    };
  }

  describe("1. Multi-Institution Registry & DNS-TXT Issuer Identity", function () {
    it("registers multiple institutions and verifies official domain", async function () {
      const { institutionRegistry, uitId, hustId } = await deployFixture();
      expect(await institutionRegistry.getInstitutionCount()).to.equal(2);
      expect(await institutionRegistry.verifyIssuerDomain(uitId, "uit.edu.vn")).to.be.true;
      expect(await institutionRegistry.verifyIssuerDomain(uitId, "fake-uit.com")).to.be.false;
      expect(await institutionRegistry.verifyIssuerDomain(hustId, "hust.edu.vn")).to.be.true;
    });

    it("blocks unauthorized users from registering spoofed universities", async function () {
      const { institutionRegistry, attacker } = await deployFixture();
      await expect(
        institutionRegistry
          .connect(attacker)
          .registerInstitution("FAKE", "Fake Uni", "fake.edu", "did:web:fake.edu", attacker.address)
      ).to.be.reverted;
    });

    it("blocks course creation if institution is suspended", async function () {
      const { institutionRegistry, gradeRegistry, ministryAdmin, schoolAdmin, zeroEthLecturer, uitId } =
        await deployFixture();
      await institutionRegistry.connect(ministryAdmin).setInstitutionActive(uitId, false);
      await expect(
        gradeRegistry
          .connect(schoolAdmin)
          .createCourse(uitId, "2025-2026-HK1", "NT547", "Blockchain Dev", zeroEthLecturer.address)
      ).to.be.revertedWithCustomError(gradeRegistry, "InactiveInstitution");
    });
  });

  describe("2. Gasless Meta-Transactions (EIP-712 / ERC-2771) & Replay Protection", function () {
    it("allows a 0-ETH lecturer wallet to anchor Merkle grades gaslessly via Relayer", async function () {
      const { gradeRegistry, forwarder, schoolAdmin, relayer, zeroEthLecturer, uitId } =
        await deployFixture();

      // Confirm lecturer truly has 0 ETH!
      expect(await ethers.provider.getBalance(zeroEthLecturer.address)).to.equal(0n);

      await gradeRegistry
        .connect(schoolAdmin)
        .createCourse(uitId, "2025-2026-HK1", "NT547", "Blockchain Programming", zeroEthLecturer.address);

      const courseKey = await gradeRegistry.computeCourseKey(uitId, "2025-2026-HK1", "NT547");

      // Build Merkle tree for 3 students
      const students = [
        { id: "22520001", score: 950, salt: ethers.id("salt-1") },
        { id: "22520002", score: 875, salt: ethers.id("salt-2") },
        { id: "22520003", score: 780, salt: ethers.id("salt-3") },
      ];
      const leaves = students.map((s) =>
        computeGradeLeaf({
          studentIdHash: ethers.keccak256(ethers.toUtf8Bytes(s.id)),
          courseKey,
          scoreScaled: s.score,
          salt: s.salt,
        })
      );
      const tree = new SimpleMerkleTree(leaves);
      const pdfHash = ethers.sha256(ethers.toUtf8Bytes("Official PDF Bytes v1"));

      // Encode calldata and sign EIP-712 off-chain with 0-ETH lecturer
      const data = gradeRegistry.interface.encodeFunctionData("anchorCourseGrades", [
        courseKey,
        tree.root,
        pdfHash,
        "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
        students.length,
      ]);

      const { chainId } = await ethers.provider.getNetwork();
      const nonce = await forwarder.nonces(zeroEthLecturer.address);
      const req = await signForwardRequest({
        signer: zeroEthLecturer,
        forwarderAddress: await forwarder.getAddress(),
        chainId,
        to: await gradeRegistry.getAddress(),
        data,
        nonce,
      });

      // Relayer sponsors gas and executes
      await expect(forwarder.connect(relayer).execute(req))
        .to.emit(gradeRegistry, "GradesAnchored")
        .withArgs(
          courseKey,
          tree.root,
          pdfHash,
          "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
          3,
          1,
          zeroEthLecturer.address
        );

      // Lecturer STILL has 0 ETH!
      expect(await ethers.provider.getBalance(zeroEthLecturer.address)).to.equal(0n);

      // Verify selective disclosure Merkle Proof for student 1 (0 gas view)
      const s1Hash = ethers.keccak256(ethers.toUtf8Bytes("22520001"));
      const proof1 = tree.getProof(leaves[0]);
      expect(
        await gradeRegistry.verifyGradeInclusion(courseKey, s1Hash, 950, students[0].salt, proof1)
      ).to.be.true;

      // Tampering score by 0.01 fails verification
      expect(
        await gradeRegistry.verifyGradeInclusion(courseKey, s1Hash, 951, students[0].salt, proof1)
      ).to.be.false;

      // PDF tamper check
      expect(await gradeRegistry.verifyDocumentPdfHash(courseKey, pdfHash)).to.be.true;
      expect(
        await gradeRegistry.verifyDocumentPdfHash(
          courseKey,
          ethers.sha256(ethers.toUtf8Bytes("Tampered PDF Bytes"))
        )
      ).to.be.false;

      // Replay attack with exact same EIP-712 request MUST revert (nonce incremented!)
      await expect(forwarder.connect(relayer).execute(req)).to.be.reverted;
    });

    it("rejects spoofed attacker trying to anchor grades via Gasless Forwarder", async function () {
      const { gradeRegistry, forwarder, schoolAdmin, relayer, zeroEthLecturer, attacker, uitId } =
        await deployFixture();

      await gradeRegistry
        .connect(schoolAdmin)
        .createCourse(uitId, "2025-2026-HK1", "NT547", "Blockchain", zeroEthLecturer.address);
      const courseKey = await gradeRegistry.computeCourseKey(uitId, "2025-2026-HK1", "NT547");

      const data = gradeRegistry.interface.encodeFunctionData("anchorCourseGrades", [
        courseKey,
        ethers.id("fake-root"),
        ethers.id("fake-pdf"),
        "cid",
        10,
      ]);

      const { chainId } = await ethers.provider.getNetwork();
      const nonce = await forwarder.nonces(attacker.address);
      const req = await signForwardRequest({
        signer: attacker,
        forwarderAddress: await forwarder.getAddress(),
        chainId,
        to: await gradeRegistry.getAddress(),
        data,
        nonce,
      });

      await expect(forwarder.connect(relayer).execute(req)).to.be.reverted;
    });
  });

  describe("3. Course Lock & Multi-Approval Appeal Workflow (Anti-Collusion)", function () {
    it("blocks direct grade overwrite after lock and enforces 2-step Dean -> Admin appeal approval", async function () {
      const { gradeRegistry, forwarder, schoolAdmin, dean, relayer, zeroEthLecturer, uitId } =
        await deployFixture();

      await gradeRegistry
        .connect(schoolAdmin)
        .createCourse(uitId, "2025-2026-HK1", "NT547", "Blockchain", zeroEthLecturer.address);
      const courseKey = await gradeRegistry.computeCourseKey(uitId, "2025-2026-HK1", "NT547");

      const s1Hash = ethers.keccak256(ethers.toUtf8Bytes("22520001"));
      const salt1 = ethers.id("salt-s1");
      const leafOld = computeGradeLeaf({ studentIdHash: s1Hash, courseKey, scoreScaled: 750, salt: salt1 });
      const leaf2 = computeGradeLeaf({
        studentIdHash: ethers.keccak256(ethers.toUtf8Bytes("22520002")),
        courseKey,
        scoreScaled: 880,
        salt: ethers.id("salt-s2"),
      });
      const treeOld = new SimpleMerkleTree([leafOld, leaf2]);

      // Admin/Lecturer anchors initial grades, then Admin locks course
      await gradeRegistry
        .connect(schoolAdmin)
        .anchorCourseGrades(courseKey, treeOld.root, ethers.id("pdf-v1"), "cid-v1", 2);
      await gradeRegistry.connect(schoolAdmin).lockCourse(courseKey);

      // Direct overwrite MUST revert
      await expect(
        gradeRegistry
          .connect(schoolAdmin)
          .anchorCourseGrades(courseKey, ethers.id("hack"), ethers.id("pdf"), "cid", 2)
      ).to.be.revertedWithCustomError(gradeRegistry, "CourseAlreadyLocked");

      // Recompute Merkle root with appealed score 7.50 -> 8.50
      const leafNew = computeGradeLeaf({ studentIdHash: s1Hash, courseKey, scoreScaled: 850, salt: salt1 });
      const treeNew = new SimpleMerkleTree([leafNew, leaf2]);

      // Step 1: Lecturer proposes appeal gaslessly via ERC-2771!
      const appealData = gradeRegistry.interface.encodeFunctionData("proposeGradeAppeal", [
        courseKey,
        s1Hash,
        750,
        850,
        treeNew.root,
        ethers.id("pdf-v2"),
        "cid-v2",
        "cid-exam-rescan-evidence",
      ]);
      const { chainId } = await ethers.provider.getNetwork();
      const nonce = await forwarder.nonces(zeroEthLecturer.address);
      const req = await signForwardRequest({
        signer: zeroEthLecturer,
        forwarderAddress: await forwarder.getAddress(),
        chainId,
        to: await gradeRegistry.getAddress(),
        data: appealData,
        nonce,
      });
      await forwarder.connect(relayer).execute(req);

      // Admin CANNOT skip Dean approval!
      await expect(
        gradeRegistry.connect(schoolAdmin).approveAppealByAdmin(1)
      ).to.be.revertedWithCustomError(gradeRegistry, "InvalidAppealState");

      // Step 2: Dean approves appeal
      await expect(gradeRegistry.connect(dean).approveAppealByDean(1))
        .to.emit(gradeRegistry, "GradeAppealDeanApproved")
        .withArgs(1, dean.address);

      // Step 3: School Admin executes final approval
      await expect(gradeRegistry.connect(schoolAdmin).approveAppealByAdmin(1))
        .to.emit(gradeRegistry, "GradeAppealExecuted")
        .withArgs(1, courseKey, s1Hash, 750, 850, treeNew.root, 2, schoolAdmin.address);

      // Old score proof now fails; new score proof passes!
      expect(
        await gradeRegistry.verifyGradeInclusion(courseKey, s1Hash, 750, salt1, treeOld.getProof(leafOld))
      ).to.be.false;
      expect(
        await gradeRegistry.verifyGradeInclusion(courseKey, s1Hash, 850, salt1, treeNew.getProof(leafNew))
      ).to.be.true;
    });
  });

  describe("4. Soulbound Token (ERC-5192) + Revocation + Lost-Wallet Re-issue", function () {
    it("enforces ERC-5192 non-transferability, supports revocation and wallet recovery reissue", async function () {
      const { sbt, schoolAdmin, student1, student2, uitId } = await deployFixture();

      // ERC-5192 interface ID check
      expect(await sbt.supportsInterface("0xb45a3c0e")).to.be.true;

      const s1Hash = ethers.keccak256(ethers.toUtf8Bytes("22520001"));
      const docHash = ethers.sha256(ethers.toUtf8Bytes("W3C VC 2.0 Transcript JSON"));

      await expect(
        sbt
          .connect(schoolAdmin)
          .issueCredential(
            student1.address,
            uitId,
            s1Hash,
            0, // SemesterTranscript
            docHash,
            "ipfs://bafybeifakeuri1"
          )
      )
        .to.emit(sbt, "Locked")
        .withArgs(1);

      expect(await sbt.locked(1)).to.be.true;
      expect(await sbt.isCredentialValid(1)).to.be.true;

      // Attempting to transfer SBT MUST revert!
      await expect(
        sbt.connect(student1).transferFrom(student1.address, student2.address, 1)
      ).to.be.revertedWithCustomError(sbt, "SoulboundTransferBlocked");

      // Lost wallet recovery: Admin re-issues token #1 to student's new wallet (student2)
      await expect(
        sbt.connect(schoolAdmin).reissueCredential(1, student2.address, "ipfs://bafybeifakeuri2")
      )
        .to.emit(sbt, "CredentialReissued")
        .withArgs(1, 2, student2.address);

      expect(await sbt.isRevoked(1)).to.be.true;
      expect(await sbt.isCredentialValid(1)).to.be.false;
      expect(await sbt.isCredentialValid(2)).to.be.true;
      expect(await sbt.ownerOf(2)).to.equal(student2.address);
      expect((await sbt.getCredentialMeta(1)).replacedByTokenId).to.equal(2);
    });
  });

  describe("5. On-Chain Bitmap Revocation & Randomized Fuzz Invariants", function () {
    it("revokes arbitrary bit indices accurately without corrupting neighboring bits", async function () {
      const { gradeRegistry, schoolAdmin } = await deployFixture();
      const testIndices = [0, 1, 7, 255, 256, 511, 1024, 9999];
      await gradeRegistry.connect(schoolAdmin).batchRevokeDocumentIndices(testIndices);

      for (const idx of testIndices) {
        expect(await gradeRegistry.isDocumentRevoked(idx)).to.be.true;
      }
      for (const cleanIdx of [2, 8, 254, 257, 512, 1025, 9998]) {
        expect(await gradeRegistry.isDocumentRevoked(cleanIdx)).to.be.false;
      }
    });

    it("fuzz tests 50 randomized Merkle grades & score bounds", async function () {
      const { gradeRegistry, schoolAdmin, zeroEthLecturer, uitId } = await deployFixture();
      await gradeRegistry
        .connect(schoolAdmin)
        .createCourse(uitId, "2025-2026-HK2", "CS101", "Fuzz Course", zeroEthLecturer.address);
      const courseKey = await gradeRegistry.computeCourseKey(uitId, "2025-2026-HK2", "CS101");

      const records = Array.from({ length: 50 }, (_, i) => ({
        studentIdHash: ethers.keccak256(ethers.toUtf8Bytes(`FUZZ-${i}`)),
        courseKey,
        scoreScaled: Math.floor(((i * 73 + 19) % 1001)), // deterministic 0..1000
        salt: ethers.keccak256(ethers.toUtf8Bytes(`fuzz-salt-${i}`)),
      }));
      const leaves = records.map(computeGradeLeaf);
      const tree = new SimpleMerkleTree(leaves);

      await gradeRegistry
        .connect(schoolAdmin)
        .anchorCourseGrades(courseKey, tree.root, ethers.id("fuzz-pdf"), "fuzz-cid", records.length);

      // Verify all 50 valid proofs and 50 tampered proofs
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const proof = tree.getProof(leaves[i]);
        expect(
          await gradeRegistry.verifyGradeInclusion(courseKey, r.studentIdHash, r.scoreScaled, r.salt, proof)
        ).to.be.true;
        const tamperedScore = r.scoreScaled === 1000 ? 999 : r.scoreScaled + 1;
        expect(
          await gradeRegistry.verifyGradeInclusion(courseKey, r.studentIdHash, tamperedScore, r.salt, proof)
        ).to.be.false;
      }

      // Lock and test out-of-range appeal score (> 1000) reverts
      await gradeRegistry.connect(schoolAdmin).lockCourse(courseKey);
      await expect(
        gradeRegistry
          .connect(schoolAdmin)
          .proposeGradeAppeal(courseKey, records[0].studentIdHash, 500, 1001, tree.root, ethers.id("p"), "c", "r")
      ).to.be.revertedWithCustomError(gradeRegistry, "InvalidScore");
    });
  });
});
