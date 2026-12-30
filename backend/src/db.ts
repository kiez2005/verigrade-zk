import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ethers } from "ethers";
import { buildPoseidon } from "circomlibjs";
import { config, loadDeployment } from "./config";
import { buildCourseMerkle } from "./services/merkle";

fs.mkdirSync(config.dataDir, { recursive: true });
const dbPath = path.join(config.dataDir, "verigrade.db");

export const db = new DatabaseSync(dbPath);

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS deployment_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      student_id TEXT PRIMARY KEY,
      student_id_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      wallet_address TEXT NOT NULL,
      institution_code TEXT NOT NULL,
      gpa_scaled INTEGER NOT NULL,
      zk_salt TEXT NOT NULL,
      zk_commitment TEXT NOT NULL,
      status_list_index INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS courses (
      course_key TEXT PRIMARY KEY,
      institution_code TEXT NOT NULL,
      institution_id TEXT NOT NULL,
      semester TEXT NOT NULL,
      course_code TEXT NOT NULL,
      course_name TEXT NOT NULL,
      lecturer_address TEXT NOT NULL,
      merkle_root TEXT DEFAULT '',
      pdf_hash TEXT DEFAULT '',
      ipfs_cid TEXT DEFAULT '',
      locked INTEGER DEFAULT 0,
      version INTEGER DEFAULT 0,
      updated_at INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS grades (
      course_key TEXT NOT NULL,
      student_id TEXT NOT NULL,
      student_id_hash TEXT NOT NULL,
      score_scaled INTEGER NOT NULL,
      salt TEXT NOT NULL,
      merkle_proof_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (course_key, student_id)
    );

    CREATE TABLE IF NOT EXISTS appeals (
      appeal_id INTEGER PRIMARY KEY,
      course_key TEXT NOT NULL,
      student_id TEXT NOT NULL,
      old_score INTEGER NOT NULL,
      new_score INTEGER NOT NULL,
      reason TEXT NOT NULL,
      reason_cid TEXT NOT NULL,
      new_merkle_root TEXT NOT NULL,
      status TEXT NOT NULL,
      proposer TEXT NOT NULL,
      dean_approver TEXT DEFAULT '',
      admin_approver TEXT DEFAULT '',
      tx_hash TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS share_links (
      token TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      hidden_courses_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      views INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS verification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL,
      verifier_type TEXT NOT NULL,
      result TEXT NOT NULL,
      details TEXT NOT NULL,
      verified_at INTEGER NOT NULL
    );
  `);
}

export async function seedInitialDataIfEmpty() {
  const deployment = loadDeployment();
  const currentSignature = `${deployment.chainId}:${deployment.addresses.GradeRegistry}:${deployment.deployedAt}`;
  const storedMeta = db
    .prepare("SELECT value FROM deployment_meta WHERE key = 'deployment_sig'")
    .get() as { value: string } | undefined;

  if (storedMeta && storedMeta.value !== currentSignature) {
    console.log("Detected new contract deployment/network — resetting off-chain DB to match...");
    db.exec(`
      DELETE FROM students;
      DELETE FROM courses;
      DELETE FROM grades;
      DELETE FROM appeals;
      DELETE FROM share_links;
      DELETE FROM verification_logs;
    `);
  }

  db.prepare(
    "INSERT INTO deployment_meta (key, value) VALUES ('deployment_sig', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(currentSignature);

  const countRow = db.prepare("SELECT COUNT(*) as c FROM students").get() as { c: number };
  if (countRow.c > 0) return;

  const uitId = deployment.institutions.UIT;
  const poseidon = await buildPoseidon("bn128");

  const studentsSeed = [
    {
      studentId: "22520001",
      fullName: "Nguyễn Minh Khoa",
      email: "22520001@gm.uit.edu.vn",
      walletAddress: deployment.demoAccounts.student1,
      institutionCode: "UIT",
      gpaScaled: 368,
      zkSalt: "918273645564738291012345",
      statusListIndex: 1,
    },
    {
      studentId: "22520002",
      fullName: "Trần Thảo Vy",
      email: "22520002@gm.uit.edu.vn",
      walletAddress: deployment.demoAccounts.student2,
      institutionCode: "UIT",
      gpaScaled: 315,
      zkSalt: "112233445566778899001122",
      statusListIndex: 2,
    },
    {
      studentId: "22520003",
      fullName: "Lê Quốc Bảo",
      email: "22520003@gm.uit.edu.vn",
      walletAddress: deployment.demoAccounts.ministryAdmin,
      institutionCode: "UIT",
      gpaScaled: 342,
      zkSalt: "556677889900112233445566",
      statusListIndex: 3,
    },
  ];

  const insertStudent = db.prepare(`
    INSERT INTO students (
      student_id, student_id_hash, full_name, email, wallet_address,
      institution_code, gpa_scaled, zk_salt, zk_commitment, status_list_index
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const s of studentsSeed) {
    const hash = ethers.keccak256(ethers.toUtf8Bytes(s.studentId));
    const commitment = poseidon.F.toString(poseidon([BigInt(s.gpaScaled), BigInt(s.zkSalt)]));
    insertStudent.run(
      s.studentId,
      hash,
      s.fullName,
      s.email,
      s.walletAddress,
      s.institutionCode,
      s.gpaScaled,
      s.zkSalt,
      commitment,
      s.statusListIndex
    );
  }

  const abiCoder = ethers.AbiCoder.defaultAbiCoder();
  const computeCourseKey = (instId: string, sem: string, code: string) =>
    ethers.keccak256(abiCoder.encode(["bytes32", "string", "string"], [instId, sem, code]));

  const coursesSeed = [
    {
      semester: "2025-2026-HK1",
      courseCode: "NT547",
      courseName: "Lập trình Blockchain nâng cao",
      locked: 1,
      grades: [
        { studentId: "22520001", scoreScaled: 950, salt: ethers.id("verigrade-salt-22520001-NT547") },
        { studentId: "22520002", scoreScaled: 840, salt: ethers.id("verigrade-salt-22520002-NT547") },
        { studentId: "22520003", scoreScaled: 790, salt: ethers.id("verigrade-salt-22520003-NT547") },
      ],
    },
    {
      semester: "2025-2026-HK1",
      courseCode: "CS112",
      courseName: "Phân tích và Thiết kế Thuật toán",
      locked: 1,
      grades: [
        { studentId: "22520001", scoreScaled: 910, salt: ethers.id("verigrade-salt-22520001-CS112") },
        { studentId: "22520002", scoreScaled: 780, salt: ethers.id("verigrade-salt-22520002-CS112") },
        { studentId: "22520003", scoreScaled: 860, salt: ethers.id("verigrade-salt-22520003-CS112") },
      ],
    },
    {
      semester: "2025-2026-HK1",
      courseCode: "PE012",
      courseName: "Giáo dục Thể chất 2",
      locked: 0,
      grades: [
        { studentId: "22520001", scoreScaled: 720, salt: ethers.id("verigrade-salt-22520001-PE012") },
        { studentId: "22520002", scoreScaled: 800, salt: ethers.id("verigrade-salt-22520002-PE012") },
        { studentId: "22520003", scoreScaled: 750, salt: ethers.id("verigrade-salt-22520003-PE012") },
      ],
    },
  ];

  const insertCourse = db.prepare(`
    INSERT INTO courses (
      course_key, institution_code, institution_id, semester, course_code,
      course_name, lecturer_address, merkle_root, pdf_hash, ipfs_cid, locked, version, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertGrade = db.prepare(`
    INSERT INTO grades (
      course_key, student_id, student_id_hash, score_scaled, salt, merkle_proof_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const now = Math.floor(Date.now() / 1000);
  for (const c of coursesSeed) {
    const courseKey = computeCourseKey(uitId, c.semester, c.courseCode);
    const merkle = buildCourseMerkle(courseKey, c.grades);
    const pdfHash = ethers.sha256(
      ethers.toUtf8Bytes(`VeriGrade-Official-${c.courseCode}-${c.semester}`)
    );

    insertCourse.run(
      courseKey,
      "UIT",
      uitId,
      c.semester,
      c.courseCode,
      c.courseName,
      deployment.demoAccounts.gaslessLecturer,
      merkle.root,
      pdfHash,
      `ipfs://local-demo-${c.courseCode.toLowerCase()}`,
      c.locked,
      1,
      now
    );

    for (const entry of merkle.entries) {
      insertGrade.run(
        courseKey,
        entry.studentId,
        entry.studentIdHash,
        entry.scoreScaled,
        entry.salt,
        JSON.stringify(entry.proof),
        now
      );
    }
  }
}
