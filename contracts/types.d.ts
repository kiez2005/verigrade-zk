declare module "circomlibjs" {
  export function buildPoseidon(curve?: string): Promise<any>;
}

declare module "snarkjs" {
  export const groth16: any;
}
