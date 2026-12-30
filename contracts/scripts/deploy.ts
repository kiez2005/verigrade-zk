import { ethers, upgrades, artifacts, network } from "hardhat";
import type { Signer } from "ethers";
import fs from "node:fs";
import path from "node:path";
import { buildPoseidon } from "circomlibjs";
import { computeGradeLeaf, SimpleMerkleTree } from "../test/helpers";

async function main() {
  const isLiveNet = network.name !== "hardhat" && network.name !== "localhost";
  const signers = await ethers.getSigners();
  const deployer = signers[0];

  // Resolve role wallets cleanly for BOTH Localhost (20 Hardhat signers) AND Sepolia (1 deployer key!)
  let schoolAdmin: Signer;
  let dean: Signer;
  let relayerAddress: string;
  let student1Address: string;
  let student2Address: string;

  if (!isLiveNet && signers.length >= 6) {
    schoolAdmin = signers[1];
    dean = signers[2];
    relayerAddress = signers[3].address;
    student1Address = signers[4].address;
    student2Address = signers[5].address;
  } else {
    // Live testnet mode (e.g. Sepolia): only 1 funded DEPLOYER_PRIVATE_KEY is required!
    schoolAdmin = deployer;
    relayerAddress = deployer.address;

    const deployerPk = process.env.DEPLOYER_PRIVATE_KEY || "";
    const deanPk =
      process.env.DEAN_PRIVATE_KEY ||
      ethers.keccak256(ethers.toUtf8Bytes(`${deployerPk}:verigrade-dean`));
    const deanWallet = new ethers.Wallet(deanPk, ethers.provider);
    dean = deanWallet;

    // Auto-fund Dean wallet with tiny gas stipend (0.004 ETH) if needed so 2-step anti-collusion appeal works live!
    const deanBal = await ethers.provider.getBalance(deanWallet.address);
    const minDeanBal = ethers.parseEther("0.002");
    if (deanBal < minDeanBal) {
      const deployerBal = await ethers.provider.getBalance(deployer.address);
      const stipend = ethers.parseEther("0.004");
      if (deployerBal > stipend * 3n) {
        console.log(`Funding Dean wallet (${deanWallet.address}) with 0.004 Sepolia ETH...`);
        const fundTx = await deployer.sendTransaction({ to: deanWallet.address, value: stipend });
        await fundTx.wait();
      } else {
        console.warn("Deployer balance low — skipping automatic Dean stipend transfer.");
      }
    }

    student1Address =
      process.env.STUDENT1_ADDRESS ||
      new ethers.Wallet(ethers.keccak256(ethers.toUtf8Bytes("verigrade-demo-student-1"))).address;
    student2Address =
      process.env.STUDENT2_ADDRESS ||
      new ethers.Wallet(ethers.keccak256(ethers.toUtf8Bytes("verigrade-demo-student-2"))).address;
  }

  // Deterministic 0-ETH lecturer wallet for Gasless EIP-712 demos!
  const ZERO_ETH_LECTURER_PK =
    "0x0000000000000000000000000000000000000000000000000000000000001337";
  const gaslessLecturer = new ethers.Wallet(ZERO_ETH_LECTURER_PK);

  const schoolAdminAddr = await schoolAdmin.getAddress();
  const deanAddr = await dean.getAddress();

  console.log(`\nDeploying VeriGrade ZK to network: ${network.name}`);
  console.log(`Deployer / Ministry Admin : ${deployer.address}`);
  console.log(`School Admin (Academic)   : ${schoolAdminAddr}`);
  console.log(`Dean (1st Approver)       : ${deanAddr}`);
  console.log(`Relayer (Gas Sponsor)     : ${relayerAddress}`);
  console.log(`Gasless Lecturer (0 ETH!) : ${gaslessLecturer.address}`);
  console.log(`Student 1 Wallet          : ${student1Address}`);
  console.log(`Student 2 Wallet          : ${student2Address}\n`);

  // 1. Deploy InstitutionRegistry
  console.log("[1/5] Deploying InstitutionRegistry...");
  const InstitutionRegistry = await ethers.getContractFactory("InstitutionRegistry");
  const institutionRegistry = await InstitutionRegistry.deploy(deployer.address);
  await institutionRegistry.waitForDeployment();

  // 2. Deploy EduForwarder (ERC-2771)
  console.log("[2/5] Deploying EduForwarder (ERC-2771)...");
  const EduForwarder = await ethers.getContractFactory("EduForwarder");
  const forwarder = await EduForwarder.deploy();
  await forwarder.waitForDeployment();

  // 3. Deploy Groth16Verifier (ZK-SNARK)
  console.log("[3/5] Deploying Groth16Verifier (ZK-SNARK BN254)...");
  const Groth16Verifier = await ethers.getContractFactory("Groth16Verifier");
  const zkVerifier = await Groth16Verifier.deploy();
  await zkVerifier.waitForDeployment();

  // 4. Deploy GradeRegistryUpgradeable behind UUPS Proxy
  console.log("[4/5] Deploying GradeRegistryUpgradeable (UUPS ERC-1967 Proxy)...");
  const GradeRegistry = await ethers.getContractFactory("GradeRegistryUpgradeable");
  const gradeRegistry = await upgrades.deployProxy(
    GradeRegistry,
    [
      schoolAdminAddr,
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
  const gradeRegistryProxyAddr = await gradeRegistry.getAddress();
  const gradeRegistryImplAddr = await upgrades.erc1967.getImplementationAddress(
    gradeRegistryProxyAddr
  );

  // 5. Deploy AcademicCredentialSBT (ERC-5192)
  console.log("[5/5] Deploying AcademicCredentialSBT (ERC-5192)...");
  const SBT = await ethers.getContractFactory("AcademicCredentialSBT");
  const sbt = await SBT.deploy(schoolAdminAddr, await forwarder.getAddress());
  await sbt.waitForDeployment();

  // ==================== SEED DEMO UNIVERSITIES & ROLES ====================
  console.log("\nSeeding demo universities, roles, Merkle grades, ZK commitments & SBTs...");
  await (
    await institutionRegistry
      .connect(deployer)
      .registerInstitution(
        "UIT",
        "Trường Đại học Công nghệ Thông tin - ĐHQG TP.HCM",
        "uit.edu.vn",
        "did:web:uit.edu.vn",
        schoolAdminAddr
      )
  ).wait();

  await (
    await institutionRegistry
      .connect(deployer)
      .registerInstitution(
        "HUST",
        "Đại học Bách khoa Hà Nội",
        "hust.edu.vn",
        "did:web:hust.edu.vn",
        schoolAdminAddr
      )
  ).wait();

  const uitId = ethers.keccak256(ethers.toUtf8Bytes("UIT"));
  const hustId = ethers.keccak256(ethers.toUtf8Bytes("HUST"));

  const DEAN_ROLE = await gradeRegistry.DEAN_ROLE();
  const LECTURER_ROLE = await gradeRegistry.LECTURER_ROLE();
  await (await gradeRegistry.connect(schoolAdmin).grantRole(DEAN_ROLE, deanAddr)).wait();
  await (
    await gradeRegistry.connect(schoolAdmin).grantRole(LECTURER_ROLE, gaslessLecturer.address)
  ).wait();
  await (await gradeRegistry.connect(schoolAdmin).grantRole(LECTURER_ROLE, deployer.address)).wait();

  // ==================== SEED DEMO COURSES & MERKLE GRADES ====================
  const coursesToSeed = [
    {
      institutionId: uitId,
      semester: "2025-2026-HK1",
      courseCode: "NT547",
      courseName: "Lập trình Blockchain nâng cao",
      lecturer: gaslessLecturer.address,
      grades: [
        { studentId: "22520001", scoreScaled: 950, salt: ethers.id("verigrade-salt-22520001-NT547") },
        { studentId: "22520002", scoreScaled: 840, salt: ethers.id("verigrade-salt-22520002-NT547") },
        { studentId: "22520003", scoreScaled: 790, salt: ethers.id("verigrade-salt-22520003-NT547") },
      ],
      lock: true,
    },
    {
      institutionId: uitId,
      semester: "2025-2026-HK1",
      courseCode: "CS112",
      courseName: "Phân tích và Thiết kế Thuật toán",
      lecturer: gaslessLecturer.address,
      grades: [
        { studentId: "22520001", scoreScaled: 910, salt: ethers.id("verigrade-salt-22520001-CS112") },
        { studentId: "22520002", scoreScaled: 780, salt: ethers.id("verigrade-salt-22520002-CS112") },
        { studentId: "22520003", scoreScaled: 860, salt: ethers.id("verigrade-salt-22520003-CS112") },
      ],
      lock: true,
    },
    {
      institutionId: uitId,
      semester: "2025-2026-HK1",
      courseCode: "PE012",
      courseName: "Giáo dục Thể chất 2",
      lecturer: gaslessLecturer.address,
      grades: [
        { studentId: "22520001", scoreScaled: 720, salt: ethers.id("verigrade-salt-22520001-PE012") },
        { studentId: "22520002", scoreScaled: 800, salt: ethers.id("verigrade-salt-22520002-PE012") },
        { studentId: "22520003", scoreScaled: 750, salt: ethers.id("verigrade-salt-22520003-PE012") },
      ],
      lock: false,
    },
  ];

  for (const c of coursesToSeed) {
    await (
      await gradeRegistry
        .connect(schoolAdmin)
        .createCourse(c.institutionId, c.semester, c.courseCode, c.courseName, c.lecturer)
    ).wait();

    const courseKey = await gradeRegistry.computeCourseKey(c.institutionId, c.semester, c.courseCode);
    const leaves = c.grades.map((g) =>
      computeGradeLeaf({
        studentIdHash: ethers.keccak256(ethers.toUtf8Bytes(g.studentId)),
        courseKey,
        scoreScaled: g.scoreScaled,
        salt: g.salt,
      })
    );
    const tree = new SimpleMerkleTree(leaves);
    const pdfHash = ethers.sha256(ethers.toUtf8Bytes(`VeriGrade-Official-${c.courseCode}-${c.semester}`));

    await (
      await gradeRegistry
        .connect(schoolAdmin)
        .anchorCourseGrades(
          courseKey,
          tree.root,
          pdfHash,
          `ipfs://local-demo-${c.courseCode.toLowerCase()}`,
          c.grades.length
        )
    ).wait();

    if (c.lock) {
      await (await gradeRegistry.connect(schoolAdmin).lockCourse(courseKey)).wait();
    }
  }

  // ==================== SEED POSEIDON GPA COMMITMENTS (BATCH TO SAVE GAS) ====================
  const poseidon = await buildPoseidon("bn128");
  const demoStudentsZk = [
    { studentId: "22520001", gpaScaled: 368n, salt: 918273645564738291012345n },
    { studentId: "22520002", gpaScaled: 315n, salt: 112233445566778899001122n },
    { studentId: "22520003", gpaScaled: 342n, salt: 556677889900112233445566n },
  ];

  await (
    await gradeRegistry.connect(schoolAdmin).batchSetGpaCommitments(
      uitId,
      demoStudentsZk.map((s) => ethers.keccak256(ethers.toUtf8Bytes(s.studentId))),
      demoStudentsZk.map((s) => BigInt(poseidon.F.toString(poseidon([s.gpaScaled, s.salt]))))
    )
  ).wait();

  // ==================== SEED SAMPLE SOULBOUND CREDENTIALS (ERC-5192) ====================
  const s1Hash = ethers.keccak256(ethers.toUtf8Bytes("22520001"));
  await (
    await sbt
      .connect(schoolAdmin)
      .issueCredential(
        student1Address,
        uitId,
        s1Hash,
        0,
        ethers.sha256(ethers.toUtf8Bytes("UIT-22520001-2025-2026-HK1-Transcript")),
        "ipfs://verigrade-vc-22520001-hk1"
      )
  ).wait();

  await (
    await sbt
      .connect(schoolAdmin)
      .issueCredential(
        student1Address,
        uitId,
        s1Hash,
        2,
        ethers.sha256(ethers.toUtf8Bytes("UIT-22520001-Top5-Blockchain-Badge")),
        "ipfs://verigrade-openbadge-22520001-nt547"
      )
  ).wait();

  // ==================== EXPORT DEPLOYMENT & ABIS ====================
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const deployBlockNumber = await ethers.provider.getBlockNumber();
  const explorerBaseUrl =
    chainId === 11155111 ? "https://sepolia.etherscan.io" : "";

  const deployment = {
    network: network.name,
    chainId,
    deployBlockNumber,
    explorerBaseUrl,
    deployedAt: new Date().toISOString(),
    addresses: {
      InstitutionRegistry: await institutionRegistry.getAddress(),
      EduForwarder: await forwarder.getAddress(),
      Groth16Verifier: await zkVerifier.getAddress(),
      GradeRegistry: gradeRegistryProxyAddr,
      GradeRegistryImplementation: gradeRegistryImplAddr,
      AcademicCredentialSBT: await sbt.getAddress(),
    },
    institutions: {
      UIT: uitId,
      HUST: hustId,
    },
    demoAccounts: {
      ministryAdmin: deployer.address,
      schoolAdmin: schoolAdminAddr,
      dean: deanAddr,
      relayer: relayerAddress,
      gaslessLecturer: gaslessLecturer.address,
      gaslessLecturerPrivateKey: ZERO_ETH_LECTURER_PK,
      student1: student1Address,
      student2: student2Address,
    },
  };

  const contractNames = [
    "InstitutionRegistry",
    "EduForwarder",
    "Groth16Verifier",
    "GradeRegistryUpgradeable",
    "AcademicCredentialSBT",
  ];

  const abis: Record<string, unknown> = {};
  for (const name of contractNames) {
    const art = await artifacts.readArtifact(name);
    abis[name] = art.abi;
  }

  const targets = [
    path.resolve(__dirname, "../../backend/src/contracts"),
    path.resolve(__dirname, "../../frontend/src/contracts"),
  ];

  for (const dir of targets) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "deployment.json"), JSON.stringify(deployment, null, 2));
    fs.writeFileSync(path.join(dir, "abis.json"), JSON.stringify(abis, null, 2));
  }

  console.log("\nDeployment complete! Exported addresses & ABIs to backend/ and frontend/:");
  console.table(deployment.addresses);

  if (explorerBaseUrl) {
    console.log("\nSepolia Etherscan Links:");
    for (const [label, addr] of Object.entries(deployment.addresses)) {
      console.log(`- ${label}: ${explorerBaseUrl}/address/${addr}`);
    }
    console.log('\nNext step: Run "npm run sepolia:verify" to verify all contracts on Etherscan!\n');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
