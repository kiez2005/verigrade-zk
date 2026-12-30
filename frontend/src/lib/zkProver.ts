declare global {
  interface Window {
    snarkjs?: {
      groth16: {
        fullProve: (
          inputs: Record<string, string>,
          wasmUrl: string,
          zkeyUrl: string
        ) => Promise<{ proof: any; publicSignals: string[] }>;
        exportSolidityCallData: (proof: any, publicSignals: string[]) => Promise<string>;
        verify: (vKey: any, publicSignals: string[], proof: any) => Promise<boolean>;
      };
    };
  }
}

export interface GeneratedZkProofBundle {
  protocol: "groth16";
  curve: "bn128";
  circuit: "gpa_threshold.circom";
  institutionId: string;
  studentId: string;
  studentIdHash: string;
  thresholdScaled: number;
  commitment: string;
  proofTimeMs: number;
  solidityCalldata: {
    pA: [string, string];
    pB: [[string, string], [string, string]];
    pC: [string, string];
    pubSignals: [string, string];
  };
  rawProof: any;
  publicSignals: string[];
  createdAt: string;
}

/**
 * Generates a real Groth16 Zero-Knowledge Proof entirely inside the user's browser (WASM).
 * The student's exact GPA and salt NEVER leave the client browser!
 */
export async function generateBrowserGpaZkProof(params: {
  institutionId: string;
  studentId: string;
  studentIdHash: string;
  actualGpaScaled: number;
  salt: string;
  thresholdScaled: number;
  commitment: string;
}): Promise<GeneratedZkProofBundle> {
  if (!window.snarkjs) {
    throw new Error("SnarkJS browser bundle (/zk/snarkjs.min.js) chưa được tải.");
  }

  const start = performance.now();
  const { proof, publicSignals } = await window.snarkjs.groth16.fullProve(
    {
      gpa: String(params.actualGpaScaled),
      salt: String(params.salt),
      threshold: String(params.thresholdScaled),
      commitment: String(params.commitment),
    },
    "/zk/gpa_threshold.wasm",
    "/zk/gpa_threshold_final.zkey"
  );

  const calldataStr = await window.snarkjs.groth16.exportSolidityCallData(proof, publicSignals);
  const [pA, pB, pC, pubSignals] = JSON.parse(`[${calldataStr}]`);
  const proofTimeMs = Math.round(performance.now() - start);

  return {
    protocol: "groth16",
    curve: "bn128",
    circuit: "gpa_threshold.circom",
    institutionId: params.institutionId,
    studentId: params.studentId,
    studentIdHash: params.studentIdHash,
    thresholdScaled: params.thresholdScaled,
    commitment: params.commitment,
    proofTimeMs,
    solidityCalldata: { pA, pB, pC, pubSignals },
    rawProof: proof,
    publicSignals,
    createdAt: new Date().toISOString(),
  };
}
