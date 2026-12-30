import { ethers } from "ethers";
import { DeploymentInfo } from "../config";

export interface DisclosedCourseRecord {
  courseKey: string;
  courseCode: string;
  courseName: string;
  semester: string;
  scoreScaled: number;
  salt: string;
  merkleProof: string[];
}

export interface W3CAcademicTranscriptVC {
  "@context": string[];
  id: string;
  type: string[];
  issuer: {
    id: string;
    name: string;
    code: string;
    domain: string;
    institutionId: string;
    registryContract: string;
  };
  validFrom: string;
  credentialSubject: {
    id: string;
    studentId: string;
    studentIdHash: string;
    fullName: string;
    walletAddress: string;
    disclosedCourses: DisclosedCourseRecord[];
    redactedCourseHashes: string[];
  };
  credentialStatus: {
    id: string;
    type: string;
    statusListIndex: number;
  };
  zkPrivacy: {
    curve: string;
    hashAlgorithm: string;
    gpaCommitment: string;
  };
  proof: {
    type: string;
    chainId: number;
    network: string;
    gradeRegistryAddress: string;
    institutionRegistryAddress: string;
    createdAt: string;
  };
}

/**
 * Generates a W3C Verifiable Credential 2.0 portable transcript (.edugrade.json)
 * supporting OpenCerts-style selective disclosure (redacting chosen courses).
 */
export function buildPortableTranscriptVC(params: {
  deployment: DeploymentInfo;
  institution: {
    code: string;
    name: string;
    domain: string;
    did: string;
    id: string;
  };
  student: {
    studentId: string;
    studentIdHash: string;
    fullName: string;
    walletAddress: string;
    zkCommitment: string;
    statusListIndex: number;
  };
  courses: DisclosedCourseRecord[];
  hiddenCourseCodes?: string[];
}): W3CAcademicTranscriptVC {
  const hiddenSet = new Set((params.hiddenCourseCodes || []).map((c) => c.toUpperCase()));

  const disclosedCourses: DisclosedCourseRecord[] = [];
  const redactedCourseHashes: string[] = [];

  for (const c of params.courses) {
    if (hiddenSet.has(c.courseCode.toUpperCase())) {
      // OpenCerts-style selective obfuscation: keep only blinded hash so verifier knows a field was redacted
      const redactedHash = ethers.keccak256(
        ethers.toUtf8Bytes(`${c.courseKey}:${c.scoreScaled}:${c.salt}`)
      );
      redactedCourseHashes.push(redactedHash);
    } else {
      disclosedCourses.push(c);
    }
  }

  return {
    "@context": [
      "https://www.w3.org/ns/credentials/v2",
      "https://verigrade-zk.edu.vn/contexts/academic-transcript/v1",
    ],
    id: `urn:uuid:verigrade-${params.institution.code.toLowerCase()}-${params.student.studentId}`,
    type: ["VerifiableCredential", "AcademicTranscriptCredential"],
    issuer: {
      id: params.institution.did,
      name: params.institution.name,
      code: params.institution.code,
      domain: params.institution.domain,
      institutionId: params.institution.id,
      registryContract: params.deployment.addresses.GradeRegistry,
    },
    validFrom: new Date().toISOString(),
    credentialSubject: {
      id: `did:pkh:eip155:${params.deployment.chainId}:${params.student.walletAddress}`,
      studentId: params.student.studentId,
      studentIdHash: params.student.studentIdHash,
      fullName: params.student.fullName,
      walletAddress: params.student.walletAddress,
      disclosedCourses,
      redactedCourseHashes,
    },
    credentialStatus: {
      id: `${params.deployment.addresses.GradeRegistry}#bitmap-${params.student.statusListIndex}`,
      type: "OnChainBitmapRevocation2026",
      statusListIndex: params.student.statusListIndex,
    },
    zkPrivacy: {
      curve: "bn128",
      hashAlgorithm: "Poseidon",
      gpaCommitment: params.student.zkCommitment,
    },
    proof: {
      type: "EthereumMerkleProof2026",
      chainId: params.deployment.chainId,
      network: params.deployment.network,
      gradeRegistryAddress: params.deployment.addresses.GradeRegistry,
      institutionRegistryAddress: params.deployment.addresses.InstitutionRegistry,
      createdAt: new Date().toISOString(),
    },
  };
}
