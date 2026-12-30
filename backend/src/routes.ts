import { Router } from "express";
import crypto from "node:crypto";
import { ethers } from "ethers";
import { buildPoseidon } from "circomlibjs";
import { db } from "./db";
import { getBlockchain } from "./services/blockchain";
import { buildCourseMerkle } from "./services/merkle";
import { getLocalIpfsContent, pinJsonToIpfs } from "./services/ipfs";
import { buildPortableTranscriptVC } from "./services/vc";
import { config } from "./config";

export const apiRouter = Router();

// ==================== HEALTH & SYSTEM OVERVIEW ====================

apiRouter.get("/health", async (_req, res) => {
  try {
    const bc = getBlockchain();
    const blockNumber = await bc.provider.getBlockNumber();
    const relayerBalance = await bc.provider.getBalance(bc.relayerWallet.address);
    const lecturerBalance = await bc.provider.getBalance(bc.deployment.demoAccounts.gaslessLecturer);
    const registryVersion = await bc.gradeRegistry.version();

    res.json({
      status: "ok",
      network: bc.deployment.network,
      chainId: bc.deployment.chainId,
      explorerBaseUrl: bc.deployment.explorerBaseUrl || "",
      blockNumber,
      registryVersion,
      ipfsMode: config.pinataJwt ? "pinata" : "local-ipfs-cache",
      addresses: bc.deployment.addresses,
      relayer: {
        address: bc.relayerWallet.address,
        balanceEth: ethers.formatEther(relayerBalance),
      },
      gaslessLecturer: {
        address: bc.deployment.demoAccounts.gaslessLecturer,
        balanceEth: ethers.formatEther(lecturerBalance),
      },
      demoAccounts: {
        ministryAdmin: bc.deployment.demoAccounts.ministryAdmin,
        schoolAdmin: bc.deployment.demoAccounts.schoolAdmin,
        dean: bc.deployment.demoAccounts.dean,
        relayer: bc.deployment.demoAccounts.relayer,
        gaslessLecturer: bc.deployment.demoAccounts.gaslessLecturer,
        gaslessLecturerPrivateKey: bc.deployment.demoAccounts.gaslessLecturerPrivateKey,
        student1: bc.deployment.demoAccounts.student1,
        student2: bc.deployment.demoAccounts.student2,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.get("/overview", async (_req, res) => {
  try {
    const bc = getBlockchain();

    // Fetch institutions live from InstitutionRegistry on-chain
    const instIds: string[] = await bc.institutionRegistry.getAllInstitutionIds();
    const institutions = await Promise.all(
      instIds.map(async (id) => {
        const inst = await bc.institutionRegistry.getInstitution(id);
        return {
          id: inst.id,
          code: inst.code,
          name: inst.name,
          domain: inst.domain,
          did: inst.did,
          adminWallet: inst.adminWallet,
          active: inst.active,
          registeredAt: Number(inst.registeredAt),
        };
      })
    );

    // Sync courses from on-chain GradeRegistry
    const courseKeys: string[] = await bc.gradeRegistry.getAllCourseKeys();
    const onChainCourses = await Promise.all(
      courseKeys.map(async (k) => {
        const c = await bc.gradeRegistry.getCourse(k);
        return {
          courseKey: c.courseKey,
          institutionId: c.institutionId,
          semester: c.semester,
          courseCode: c.courseCode,
          courseName: c.courseName,
          lecturer: c.lecturer,
          merkleRoot: c.merkleRoot,
          pdfHash: c.pdfHash,
          ipfsCid: c.ipfsCid,
          studentCount: Number(c.studentCount),
          version: Number(c.version),
          updatedAt: Number(c.updatedAt),
          locked: c.locked,
        };
      })
    );

    // Fetch appeals from on-chain
    const nextAppealId = Number(await bc.gradeRegistry.nextAppealId());
    const statusLabels = ["Pending", "DeanApproved", "Executed", "Rejected"];
    const appeals = [];
    for (let id = 1; id < nextAppealId; id++) {
      const a = await bc.gradeRegistry.getAppeal(id);
      const localAppeal = db
        .prepare("SELECT student_id, reason FROM appeals WHERE appeal_id = ?")
        .get(id) as { student_id: string; reason: string } | undefined;
      appeals.push({
        appealId: Number(a.appealId),
        courseKey: a.courseKey,
        studentIdHash: a.studentIdHash,
        studentId: localAppeal?.student_id || a.studentIdHash.slice(0, 12) + "...",
        oldScore: Number(a.oldScore),
        newScore: Number(a.newScore),
        newMerkleRoot: a.newMerkleRoot,
        reasonCid: a.reasonCid,
        reason: localAppeal?.reason || "Phúc khảo điểm học phần",
        proposer: a.proposer,
        deanApprover: a.deanApprover,
        adminApprover: a.adminApprover,
        createdAt: Number(a.createdAt),
        resolvedAt: Number(a.resolvedAt),
        status: statusLabels[Number(a.status)] || "Unknown",
      });
    }

    // Fetch issued SBTs from on-chain
    const totalIssued = Number(await bc.sbt.totalIssued());
    const credTypes = ["SemesterTranscript", "GraduationDiploma", "MicroCredential"];
    const sbts = [];
    for (let tokenId = 1; tokenId <= totalIssued; tokenId++) {
      const meta = await bc.sbt.getCredentialMeta(tokenId);
      const owner = await bc.sbt.ownerOf(tokenId);
      const uri = await bc.sbt.tokenURI(tokenId);
      const revoked = await bc.sbt.isRevoked(tokenId);
      const locked = await bc.sbt.locked(tokenId);
      sbts.push({
        tokenId,
        owner,
        institutionId: meta.institutionId,
        studentIdHash: meta.studentIdHash,
        credType: credTypes[Number(meta.credType)] || "SemesterTranscript",
        documentHash: meta.documentHash,
        issuedAt: Number(meta.issuedAt),
        replacedByTokenId: Number(meta.replacedByTokenId),
        uri,
        revoked,
        locked,
      });
    }

    // Query immutable on-chain Audit Trail events (Etherscan V2 API on Sepolia for unlimited block range; direct RPC on localhost)
    let auditTrail: Array<{
      type: string;
      txHash: string;
      blockNumber: number;
      courseKey: string;
      actor: string;
      summary: string;
    }> = [];
    try {
      const parseRawLog = (raw: { topics: string[]; data: string; transactionHash: string; blockNumber: number }) => {
        try {
          const parsed = bc.gradeRegistry.interface.parseLog({
            topics: raw.topics,
            data: raw.data,
          });
          if (!parsed) return null;
          if (parsed.name === "GradesAnchored") {
            return {
              type: "GradesAnchored",
              txHash: raw.transactionHash,
              blockNumber: raw.blockNumber,
              courseKey: parsed.args.courseKey,
              actor: parsed.args.submittedBy,
              summary: `Neo Merkle Root v${Number(parsed.args.version)} (${Number(parsed.args.studentCount)} SV)`,
            };
          }
          if (parsed.name === "CourseLocked") {
            return {
              type: "CourseLocked",
              txHash: raw.transactionHash,
              blockNumber: raw.blockNumber,
              courseKey: parsed.args.courseKey,
              actor: parsed.args.lockedBy,
              summary: "Chốt sổ điểm cuối kỳ (Khóa sửa trực tiếp)",
            };
          }
          if (parsed.name === "GradeAppealExecuted") {
            return {
              type: "GradeAppealExecuted",
              txHash: raw.transactionHash,
              blockNumber: raw.blockNumber,
              courseKey: parsed.args.courseKey,
              actor: parsed.args.adminApprover,
              summary: `Phúc khảo #${Number(parsed.args.appealId)}: ${(Number(parsed.args.oldScore) / 100).toFixed(2)} -> ${(Number(parsed.args.newScore) / 100).toFixed(2)} (v${Number(parsed.args.newVersion)})`,
            };
          }
          return null;
        } catch {
          return null;
        }
      };

      if (bc.deployment.chainId === 11155111 && config.etherscanApiKey) {
        const fromBlock = Math.max(0, (bc.deployment.deployBlockNumber ?? 0) - 200);
        const url = `https://api.etherscan.io/v2/api?chainid=11155111&module=logs&action=getLogs&fromBlock=${fromBlock}&toBlock=latest&address=${bc.deployment.addresses.GradeRegistry}&apikey=${config.etherscanApiKey}`;
        const esRes = await fetch(url);
        const esJson = (await esRes.json()) as { status: string; result: any[] };
        if (esJson.status === "1" && Array.isArray(esJson.result)) {
          auditTrail = esJson.result
            .map((r) =>
              parseRawLog({
                topics: r.topics,
                data: r.data,
                transactionHash: r.transactionHash,
                blockNumber: Number(r.blockNumber),
              })
            )
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
            .sort((a, b) => b.blockNumber - a.blockNumber);
        }
      } else {
        const latestBlock = await bc.provider.getBlockNumber();
        const fromBlock = bc.deployment.chainId === 31337 ? 0 : Math.max(0, latestBlock - 9);
        const [anchoredEvents, appealExecEvents, lockEvents] = await Promise.all([
          bc.gradeRegistry.queryFilter(bc.gradeRegistry.filters.GradesAnchored(), fromBlock, latestBlock),
          bc.gradeRegistry.queryFilter(bc.gradeRegistry.filters.GradeAppealExecuted(), fromBlock, latestBlock),
          bc.gradeRegistry.queryFilter(bc.gradeRegistry.filters.CourseLocked(), fromBlock, latestBlock),
        ]);
        auditTrail = [...anchoredEvents, ...lockEvents, ...appealExecEvents]
          .map((e: any) =>
            parseRawLog({
              topics: [...e.topics],
              data: e.data,
              transactionHash: e.transactionHash,
              blockNumber: e.blockNumber,
            })
          )
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .sort((a, b) => b.blockNumber - a.blockNumber);
      }
    } catch (logErr: any) {
      console.warn("Audit log query skipped:", logErr.message);
    }

    const students = db
      .prepare(
        "SELECT student_id, student_id_hash, full_name, email, wallet_address, institution_code, gpa_scaled, zk_commitment, status_list_index FROM students"
      )
      .all();

    res.json({
      institutions,
      courses: onChainCourses,
      students,
      appeals,
      sbts,
      auditTrail,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== GASLESS RELAYER (EIP-712 / ERC-2771) ====================

apiRouter.post("/relayer/forward", async (req, res) => {
  try {
    const { request, syncMeta } = req.body;
    if (!request || !request.signature) {
      return res.status(400).json({ error: "Missing signed ForwardRequest" });
    }

    const bc = getBlockchain();
    const relayResult = await bc.relayForwardRequest(request);

    // Sync off-chain privacy DB after on-chain confirmation
    const now = Math.floor(Date.now() / 1000);
    if (syncMeta?.action === "anchorCourseGrades" && syncMeta.courseKey && syncMeta.entries) {
      db.prepare(
        `UPDATE courses SET merkle_root = ?, pdf_hash = ?, ipfs_cid = ?, version = version + 1, updated_at = ? WHERE course_key = ?`
      ).run(
        syncMeta.merkleRoot,
        syncMeta.pdfHash,
        syncMeta.ipfsCid,
        now,
        syncMeta.courseKey
      );

      const upsertGrade = db.prepare(`
        INSERT INTO grades (course_key, student_id, student_id_hash, score_scaled, salt, merkle_proof_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(course_key, student_id) DO UPDATE SET
          score_scaled = excluded.score_scaled,
          salt = excluded.salt,
          merkle_proof_json = excluded.merkle_proof_json,
          updated_at = excluded.updated_at
      `);

      for (const e of syncMeta.entries) {
        upsertGrade.run(
          syncMeta.courseKey,
          e.studentId,
          e.studentIdHash,
          e.scoreScaled,
          e.salt,
          JSON.stringify(e.proof),
          now
        );
      }
    } else if (syncMeta?.action === "proposeGradeAppeal") {
      const nextId = Number(await bc.gradeRegistry.nextAppealId()) - 1;
      db.prepare(`
        INSERT OR REPLACE INTO appeals (
          appeal_id, course_key, student_id, old_score, new_score, reason, reason_cid,
          new_merkle_root, status, proposer, tx_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        nextId,
        syncMeta.courseKey,
        syncMeta.studentId,
        syncMeta.oldScore,
        syncMeta.newScore,
        syncMeta.reason,
        syncMeta.reasonCid,
        syncMeta.newMerkleRoot,
        "Pending",
        request.from,
        relayResult.txHash,
        now
      );

      // Save pending updated Merkle entries temporarily inside local IPFS / memory via appeals table
      if (syncMeta.updatedEntries) {
        await pinJsonToIpfs(
          { appealId: nextId, courseKey: syncMeta.courseKey, entries: syncMeta.updatedEntries },
          `appeal-${nextId}-merkle-snapshot`
        );
      }
    }

    res.json({
      success: true,
      ...relayResult,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.shortMessage || err.message });
  }
});

// ==================== LECTURER PORTAL ENDPOINTS ====================

apiRouter.get("/courses/:courseKey/grades", (req, res) => {
  const grades = db
    .prepare(
      `SELECT g.course_key, g.student_id, g.student_id_hash, g.score_scaled, g.salt, g.merkle_proof_json, g.updated_at,
              COALESCE(s.full_name, 'Sinh viên ' || g.student_id) as full_name
       FROM grades g
       LEFT JOIN students s ON s.student_id = g.student_id
       WHERE g.course_key = ?
       ORDER BY g.student_id ASC`
    )
    .all(req.params.courseKey);

  res.json({ grades });
});

apiRouter.post("/lecturer/prepare-anchor", async (req, res) => {
  try {
    const { courseKey, signerAddress, grades } = req.body as {
      courseKey: string;
      signerAddress: string;
      grades: Array<{ studentId: string; scoreScaled: number }>;
    };

    if (!courseKey || !signerAddress || !Array.isArray(grades) || grades.length === 0) {
      return res.status(400).json({ error: "Missing courseKey, signerAddress, or grades[]" });
    }
    for (const g of grades) {
      if (g.scoreScaled < 0 || g.scoreScaled > 1000) {
        return res.status(400).json({ error: `Invalid scoreScaled for ${g.studentId}` });
      }
    }

    const bc = getBlockchain();
    const merkle = buildCourseMerkle(courseKey, grades);

    // Deterministic official PDF payload hash
    const pdfCanonical = JSON.stringify({ courseKey, root: merkle.root, count: grades.length });
    const pdfHash = ethers.sha256(ethers.toUtf8Bytes(pdfCanonical));

    // Pin salted manifest metadata (NO plaintext PII) to IPFS
    const ipfsRes = await pinJsonToIpfs(
      {
        schema: "verigrade-course-manifest/v1",
        courseKey,
        merkleRoot: merkle.root,
        pdfHash,
        studentCount: grades.length,
        anchoredAt: new Date().toISOString(),
        leaves: merkle.entries.map((e) => e.leaf),
      },
      `course-manifest-${courseKey.slice(0, 10)}`
    );

    const calldata = bc.gradeRegistry.interface.encodeFunctionData("anchorCourseGrades", [
      courseKey,
      merkle.root,
      pdfHash,
      ipfsRes.cid,
      grades.length,
    ]);

    const nonce = await bc.forwarder.nonces(signerAddress);

    res.json({
      courseKey,
      merkleRoot: merkle.root,
      pdfHash,
      ipfsCid: ipfsRes.cid,
      ipfsProvider: ipfsRes.provider,
      entries: merkle.entries,
      forwardRequestParams: {
        from: signerAddress,
        to: bc.deployment.addresses.GradeRegistry,
        value: "0",
        gas: "500000",
        nonce: nonce.toString(),
        deadline: Math.floor(Date.now() / 1000) + 3600,
        data: calldata,
      },
      eip712Domain: {
        name: "VeriGradeForwarder",
        version: "1",
        chainId: bc.deployment.chainId,
        verifyingContract: bc.deployment.addresses.EduForwarder,
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiRouter.post("/lecturer/prepare-appeal", async (req, res) => {
  try {
    const { courseKey, signerAddress, studentId, newScoreScaled, reason } = req.body as {
      courseKey: string;
      signerAddress: string;
      studentId: string;
      newScoreScaled: number;
      reason: string;
    };

    const existingGrades = db
      .prepare("SELECT student_id, score_scaled, salt FROM grades WHERE course_key = ?")
      .all(courseKey) as Array<{ student_id: string; score_scaled: number; salt: string }>;

    const target = existingGrades.find((g) => g.student_id === studentId);
    if (!target) {
      return res.status(404).json({ error: `Student ${studentId} not found in course` });
    }

    const updatedInput = existingGrades.map((g) => ({
      studentId: g.student_id,
      scoreScaled: g.student_id === studentId ? newScoreScaled : g.score_scaled,
      salt: g.salt,
    }));

    const newMerkle = buildCourseMerkle(courseKey, updatedInput);
    const newPdfHash = ethers.sha256(
      ethers.toUtf8Bytes(JSON.stringify({ courseKey, root: newMerkle.root, appealed: studentId }))
    );

    const reasonPin = await pinJsonToIpfs(
      {
        type: "GradeAppealEvidence",
        courseKey,
        studentIdHash: ethers.keccak256(ethers.toUtf8Bytes(studentId)),
        oldScore: target.score_scaled,
        newScore: newScoreScaled,
        reason,
        submittedAt: new Date().toISOString(),
      },
      `appeal-reason-${studentId}`
    );

    const manifestPin = await pinJsonToIpfs(
      {
        schema: "verigrade-course-manifest/v1",
        courseKey,
        merkleRoot: newMerkle.root,
        pdfHash: newPdfHash,
        studentCount: updatedInput.length,
        updatedByAppeal: true,
        entries: newMerkle.entries,
      },
      `course-appeal-manifest-${courseKey.slice(0, 10)}`
    );

    const bc = getBlockchain();
    const studentIdHash = ethers.keccak256(ethers.toUtf8Bytes(studentId));
    const calldata = bc.gradeRegistry.interface.encodeFunctionData("proposeGradeAppeal", [
      courseKey,
      studentIdHash,
      target.score_scaled,
      newScoreScaled,
      newMerkle.root,
      newPdfHash,
      manifestPin.cid,
      reasonPin.cid,
    ]);

    const nonce = await bc.forwarder.nonces(signerAddress);

    res.json({
      courseKey,
      studentId,
      oldScore: target.score_scaled,
      newScore: newScoreScaled,
      newMerkleRoot: newMerkle.root,
      newPdfHash,
      newIpfsCid: manifestPin.cid,
      reasonCid: reasonPin.cid,
      updatedEntries: newMerkle.entries,
      forwardRequestParams: {
        from: signerAddress,
        to: bc.deployment.addresses.GradeRegistry,
        value: "0",
        gas: "600000",
        nonce: nonce.toString(),
        deadline: Math.floor(Date.now() / 1000) + 3600,
        data: calldata,
      },
      eip712Domain: {
        name: "VeriGradeForwarder",
        version: "1",
        chainId: bc.deployment.chainId,
        verifyingContract: bc.deployment.addresses.EduForwarder,
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==================== ADMIN / MINISTRY / DEAN PORTAL ENDPOINTS ====================

apiRouter.post("/admin/institutions", async (req, res) => {
  try {
    const { code, name, domain, did, adminWallet } = req.body;
    const bc = getBlockchain();
    const tx = await (bc.institutionRegistry.connect(bc.ministryWallet) as ethers.Contract).registerInstitution(
      code,
      name,
      domain,
      did || `did:web:${domain}`,
      adminWallet || bc.schoolAdminWallet.address
    );
    const receipt = await tx.wait();
    res.json({ success: true, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/courses", async (req, res) => {
  try {
    const { institutionCode, semester, courseCode, courseName, lecturerAddress } = req.body;
    const bc = getBlockchain();
    const instId = ethers.keccak256(ethers.toUtf8Bytes(institutionCode || "UIT"));
    const lecturer = lecturerAddress || bc.deployment.demoAccounts.gaslessLecturer;

    const tx = await (bc.gradeRegistry.connect(bc.schoolAdminWallet) as ethers.Contract).createCourse(
      instId,
      semester,
      courseCode,
      courseName,
      lecturer
    );
    const receipt = await tx.wait();
    const courseKey = await bc.gradeRegistry.computeCourseKey(instId, semester, courseCode);

    db.prepare(`
      INSERT OR REPLACE INTO courses (
        course_key, institution_code, institution_id, semester, course_code,
        course_name, lecturer_address, locked, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
    `).run(
      courseKey,
      institutionCode || "UIT",
      instId,
      semester,
      courseCode,
      courseName,
      lecturer,
      Math.floor(Date.now() / 1000)
    );

    res.json({ success: true, courseKey, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/courses/:courseKey/lock", async (req, res) => {
  try {
    const bc = getBlockchain();
    const tx = await (bc.gradeRegistry.connect(bc.schoolAdminWallet) as ethers.Contract).lockCourse(
      req.params.courseKey
    );
    const receipt = await tx.wait();
    db.prepare("UPDATE courses SET locked = 1 WHERE course_key = ?").run(req.params.courseKey);
    res.json({ success: true, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/appeals/:appealId/dean-approve", async (req, res) => {
  try {
    const appealId = Number(req.params.appealId);
    const bc = getBlockchain();
    const tx = await (bc.gradeRegistry.connect(bc.deanWallet) as ethers.Contract).approveAppealByDean(
      appealId
    );
    const receipt = await tx.wait();
    db.prepare("UPDATE appeals SET status = 'DeanApproved', dean_approver = ? WHERE appeal_id = ?").run(
      bc.deanWallet.address,
      appealId
    );
    res.json({ success: true, txHash: receipt.hash, dean: bc.deanWallet.address });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/appeals/:appealId/admin-approve", async (req, res) => {
  try {
    const appealId = Number(req.params.appealId);
    const bc = getBlockchain();
    const appealOnChain = await bc.gradeRegistry.getAppeal(appealId);
    const tx = await (bc.gradeRegistry.connect(bc.schoolAdminWallet) as ethers.Contract).approveAppealByAdmin(
      appealId
    );
    const receipt = await tx.wait();

    // Sync updated score & recompute Merkle proofs in off-chain DB
    const courseKey = appealOnChain.courseKey as string;
    const studentHash = (appealOnChain.studentIdHash as string).toLowerCase();
    const newScore = Number(appealOnChain.newScore);
    const existingGrades = db
      .prepare("SELECT student_id, student_id_hash, score_scaled, salt FROM grades WHERE course_key = ?")
      .all(courseKey) as Array<{
      student_id: string;
      student_id_hash: string;
      score_scaled: number;
      salt: string;
    }>;

    if (existingGrades.length > 0) {
      const updated = existingGrades.map((g) => ({
        studentId: g.student_id,
        scoreScaled: g.student_id_hash.toLowerCase() === studentHash ? newScore : g.score_scaled,
        salt: g.salt,
      }));
      const merkle = buildCourseMerkle(courseKey, updated);
      const now = Math.floor(Date.now() / 1000);
      const updateStmt = db.prepare(
        "UPDATE grades SET score_scaled = ?, merkle_proof_json = ?, updated_at = ? WHERE course_key = ? AND student_id = ?"
      );
      for (const e of merkle.entries) {
        updateStmt.run(e.scoreScaled, JSON.stringify(e.proof), now, courseKey, e.studentId);
      }
      db.prepare("UPDATE courses SET merkle_root = ?, version = version + 1, updated_at = ? WHERE course_key = ?").run(
        merkle.root,
        now,
        courseKey
      );
    }

    db.prepare("UPDATE appeals SET status = 'Executed', admin_approver = ? WHERE appeal_id = ?").run(
      bc.schoolAdminWallet.address,
      appealId
    );

    res.json({ success: true, txHash: receipt.hash, admin: bc.schoolAdminWallet.address });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/appeals/:appealId/reject", async (req, res) => {
  try {
    const appealId = Number(req.params.appealId);
    const { reason } = req.body;
    const bc = getBlockchain();
    const tx = await (bc.gradeRegistry.connect(bc.deanWallet) as ethers.Contract).rejectAppeal(
      appealId,
      reason || "Không đủ căn cứ phúc khảo"
    );
    const receipt = await tx.wait();
    db.prepare("UPDATE appeals SET status = 'Rejected' WHERE appeal_id = ?").run(appealId);
    res.json({ success: true, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/sbt/issue", async (req, res) => {
  try {
    const { studentId, credType = 0, title, recipientWallet } = req.body;
    const student = db
      .prepare("SELECT * FROM students WHERE student_id = ?")
      .get(studentId) as any;
    if (!student) return res.status(404).json({ error: "Student not found" });

    const bc = getBlockchain();
    const instId = ethers.keccak256(ethers.toUtf8Bytes(student.institution_code));
    const recipient = recipientWallet || student.wallet_address;

    const credTypeNames = ["SemesterTranscript", "GraduationDiploma", "MicroCredential"];
    const metadata = {
      "@context": [
        "https://www.w3.org/ns/credentials/v2",
        "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json",
      ],
      name: title || `VeriGrade ${credTypeNames[credType]} - ${student.student_id}`,
      description: `Soulbound ERC-5192 Academic Credential issued by ${student.institution_code}`,
      type: ["VerifiableCredential", credTypeNames[credType]],
      recipientWallet: recipient,
      studentIdHash: student.student_id_hash,
      issuedAt: new Date().toISOString(),
    };

    const pinned = await pinJsonToIpfs(metadata, `sbt-${student.student_id}-${Date.now()}`);
    const docHash = ethers.sha256(ethers.toUtf8Bytes(JSON.stringify(metadata)));

    const tx = await (bc.sbt.connect(bc.schoolAdminWallet) as ethers.Contract).issueCredential(
      recipient,
      instId,
      student.student_id_hash,
      Number(credType),
      docHash,
      `ipfs://${pinned.cid}`
    );
    const receipt = await tx.wait();
    const total = Number(await bc.sbt.totalIssued());

    res.json({
      success: true,
      tokenId: total,
      txHash: receipt.hash,
      ipfsCid: pinned.cid,
      documentHash: docHash,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/sbt/:tokenId/revoke", async (req, res) => {
  try {
    const bc = getBlockchain();
    const tx = await (bc.sbt.connect(bc.schoolAdminWallet) as ethers.Contract).revokeCredential(
      Number(req.params.tokenId),
      req.body?.reason || "Administrative revocation"
    );
    const receipt = await tx.wait();
    res.json({ success: true, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/sbt/:tokenId/reissue", async (req, res) => {
  try {
    const { newRecipient } = req.body;
    if (!newRecipient || !ethers.isAddress(newRecipient)) {
      return res.status(400).json({ error: "Invalid newRecipient Ethereum address" });
    }
    const bc = getBlockchain();
    const oldTokenId = Number(req.params.tokenId);
    const oldUri = await bc.sbt.tokenURI(oldTokenId);

    const tx = await (bc.sbt.connect(bc.schoolAdminWallet) as ethers.Contract).reissueCredential(
      oldTokenId,
      newRecipient,
      `${oldUri}?reissued=${Date.now()}`
    );
    const receipt = await tx.wait();
    const newTokenId = Number(await bc.sbt.totalIssued());
    res.json({ success: true, oldTokenId, newTokenId, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

apiRouter.post("/admin/students/update-gpa", async (req, res) => {
  try {
    const { studentId, gpaScaled } = req.body;
    const student = db.prepare("SELECT * FROM students WHERE student_id = ?").get(studentId) as any;
    if (!student) return res.status(404).json({ error: "Student not found" });

    const poseidon = await buildPoseidon("bn128");
    const commitment = poseidon.F.toString(
      poseidon([BigInt(gpaScaled), BigInt(student.zk_salt)])
    );
    const bc = getBlockchain();
    const instId = ethers.keccak256(ethers.toUtf8Bytes(student.institution_code));
    const tx = await (bc.gradeRegistry.connect(bc.schoolAdminWallet) as ethers.Contract).setGpaCommitment(
      instId,
      student.student_id_hash,
      BigInt(commitment)
    );
    const receipt = await tx.wait();

    db.prepare("UPDATE students SET gpa_scaled = ?, zk_commitment = ? WHERE student_id = ?").run(
      gpaScaled,
      commitment,
      studentId
    );
    res.json({ success: true, commitment, txHash: receipt.hash });
  } catch (err: any) {
    res.status(400).json({ error: err.reason || err.message });
  }
});

// ==================== STUDENT PORTAL ENDPOINTS ====================

apiRouter.get("/students/:studentId", async (req, res) => {
  try {
    const student = db
      .prepare("SELECT * FROM students WHERE student_id = ?")
      .get(req.params.studentId) as any;
    if (!student) return res.status(404).json({ error: "Student not found" });

    const bc = getBlockchain();
    const grades = db
      .prepare(
        `SELECT g.*, c.course_code, c.course_name, c.semester, c.merkle_root, c.pdf_hash, c.locked, c.version
         FROM grades g
         JOIN courses c ON c.course_key = g.course_key
         WHERE g.student_id = ?
         ORDER BY c.course_code ASC`
      )
      .all(student.student_id)
      .map((row: any) => ({
        ...row,
        merkleProof: JSON.parse(row.merkle_proof_json),
      }));

    // Fetch student's SBT tokens on-chain
    const tokenIds: bigint[] = await bc.sbt.getTokensByStudent(student.student_id_hash);
    const credTypes = ["SemesterTranscript", "GraduationDiploma", "MicroCredential"];
    const sbts = await Promise.all(
      tokenIds.map(async (tid) => {
        const tokenId = Number(tid);
        const meta = await bc.sbt.getCredentialMeta(tokenId);
        return {
          tokenId,
          owner: await bc.sbt.ownerOf(tokenId),
          uri: await bc.sbt.tokenURI(tokenId),
          revoked: await bc.sbt.isRevoked(tokenId),
          locked: await bc.sbt.locked(tokenId),
          credType: credTypes[Number(meta.credType)] || "SemesterTranscript",
          documentHash: meta.documentHash,
          issuedAt: Number(meta.issuedAt),
          replacedByTokenId: Number(meta.replacedByTokenId),
        };
      })
    );

    const shareLinks = db
      .prepare("SELECT * FROM share_links WHERE student_id = ? ORDER BY created_at DESC")
      .all(student.student_id);

    const verificationLogs = db
      .prepare("SELECT * FROM verification_logs WHERE student_id = ? ORDER BY verified_at DESC LIMIT 20")
      .all(student.student_id);

    const isRevokedOnChain = await bc.gradeRegistry.isDocumentRevoked(student.status_list_index);

    res.json({
      student: {
        ...student,
        isRevokedOnChain,
      },
      grades,
      sbts,
      shareLinks,
      verificationLogs,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.post("/students/:studentId/vc", async (req, res) => {
  try {
    const { hiddenCourseCodes = [] } = req.body as { hiddenCourseCodes?: string[] };
    const student = db
      .prepare("SELECT * FROM students WHERE student_id = ?")
      .get(req.params.studentId) as any;
    if (!student) return res.status(404).json({ error: "Student not found" });

    const bc = getBlockchain();
    const instId = ethers.keccak256(ethers.toUtf8Bytes(student.institution_code));
    const inst = await bc.institutionRegistry.getInstitution(instId);

    const rows = db
      .prepare(
        `SELECT g.*, c.course_code, c.course_name, c.semester
         FROM grades g
         JOIN courses c ON c.course_key = g.course_key
         WHERE g.student_id = ?`
      )
      .all(student.student_id) as any[];

    const vc = buildPortableTranscriptVC({
      deployment: bc.deployment,
      institution: {
        id: inst.id,
        code: inst.code,
        name: inst.name,
        domain: inst.domain,
        did: inst.did,
      },
      student: {
        studentId: student.student_id,
        studentIdHash: student.student_id_hash,
        fullName: student.full_name,
        walletAddress: student.wallet_address,
        zkCommitment: student.zk_commitment,
        statusListIndex: student.status_list_index,
      },
      courses: rows.map((r) => ({
        courseKey: r.course_key,
        courseCode: r.course_code,
        courseName: r.course_name,
        semester: r.semester,
        scoreScaled: r.score_scaled,
        salt: r.salt,
        merkleProof: JSON.parse(r.merkle_proof_json),
      })),
      hiddenCourseCodes,
    });

    res.json({ vc });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiRouter.post("/students/:studentId/share-link", (req, res) => {
  const { hiddenCourseCodes = [], ttlHours = 168 } = req.body;
  const token = crypto.randomBytes(12).toString("hex");
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + Number(ttlHours) * 3600;

  db.prepare(
    `INSERT INTO share_links (token, student_id, hidden_courses_json, expires_at, views, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`
  ).run(token, req.params.studentId, JSON.stringify(hiddenCourseCodes), expiresAt, now);

  res.json({ token, expiresAt, hiddenCourseCodes });
});

// ==================== PUBLIC VERIFIER & SHARE LINK ENDPOINTS ====================

apiRouter.get("/share/:token", async (req, res) => {
  try {
    const link = db
      .prepare("SELECT * FROM share_links WHERE token = ?")
      .get(req.params.token) as any;
    if (!link) return res.status(404).json({ error: "Share link not found" });
    if (Math.floor(Date.now() / 1000) > link.expires_at) {
      return res.status(410).json({ error: "Share link has expired" });
    }

    db.prepare("UPDATE share_links SET views = views + 1 WHERE token = ?").run(link.token);
    db.prepare(
      `INSERT INTO verification_logs (student_id, verifier_type, result, details, verified_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      link.student_id,
      "ShareLink",
      "Viewed",
      `Nhà tuyển dụng mở link chia sẻ (${link.token.slice(0, 8)}...)`,
      Math.floor(Date.now() / 1000)
    );

    const student = db
      .prepare("SELECT * FROM students WHERE student_id = ?")
      .get(link.student_id) as any;
    const bc = getBlockchain();
    const instId = ethers.keccak256(ethers.toUtf8Bytes(student.institution_code));
    const inst = await bc.institutionRegistry.getInstitution(instId);

    const rows = db
      .prepare(
        `SELECT g.*, c.course_code, c.course_name, c.semester
         FROM grades g
         JOIN courses c ON c.course_key = g.course_key
         WHERE g.student_id = ?`
      )
      .all(student.student_id) as any[];

    const vc = buildPortableTranscriptVC({
      deployment: bc.deployment,
      institution: {
        id: inst.id,
        code: inst.code,
        name: inst.name,
        domain: inst.domain,
        did: inst.did,
      },
      student: {
        studentId: student.student_id,
        studentIdHash: student.student_id_hash,
        fullName: student.full_name,
        walletAddress: student.wallet_address,
        zkCommitment: student.zk_commitment,
        statusListIndex: student.status_list_index,
      },
      courses: rows.map((r) => ({
        courseKey: r.course_key,
        courseCode: r.course_code,
        courseName: r.course_name,
        semester: r.semester,
        scoreScaled: r.score_scaled,
        salt: r.salt,
        merkleProof: JSON.parse(r.merkle_proof_json),
      })),
      hiddenCourseCodes: JSON.parse(link.hidden_courses_json),
    });

    res.json({ vc, expiresAt: link.expires_at, views: link.views + 1 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.post("/verify/log", (req, res) => {
  const { studentId, verifierType, result, details } = req.body;
  if (studentId) {
    db.prepare(
      `INSERT INTO verification_logs (student_id, verifier_type, result, details, verified_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      studentId,
      verifierType || "PublicVerifier",
      result || "Valid",
      details || "Verified on-chain",
      Math.floor(Date.now() / 1000)
    );
  }
  res.json({ logged: true });
});

apiRouter.get("/ipfs/:cid", (req, res) => {
  const content = getLocalIpfsContent(req.params.cid);
  if (!content) return res.status(404).json({ error: "CID not found in local IPFS cache" });
  res.type("application/json").send(content);
});
