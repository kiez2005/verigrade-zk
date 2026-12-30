pragma circom 2.1.6;

include "../node_modules/circomlib/circuits/poseidon.circom";
include "../node_modules/circomlib/circuits/comparators.circom";
include "../node_modules/circomlib/circuits/bitify.circom";

/**
 * VeriGrade ZK — Privacy-Preserving GPA Threshold Proof (Groth16)
 *
 * Proves that a student holds a private (gpa, salt) pair such that:
 *   1. Poseidon(gpa, salt) == commitment (matches official university on-chain commitment)
 *   2. 0 <= gpa <= 400        (scaled x100, e.g., 3.68 => 368; prevents field wrap-around)
 *   3. 0 <= threshold <= 400  (e.g., 3.20 => 320 for Honors / Distinction)
 *   4. gpa >= threshold
 *
 * Without revealing the student's exact GPA or salt to the verifier!
 */
template GpaThresholdProof() {
    // Private inputs (known only to the student)
    signal input gpa;
    signal input salt;

    // Public inputs (verified on-chain by Groth16Verifier.sol)
    signal input threshold;
    signal input commitment;

    // 1. Range-bit checks to prevent prime-field wrap-around attacks
    component gpaBits = Num2Bits(9);
    gpaBits.in <== gpa;

    component thresholdBits = Num2Bits(9);
    thresholdBits.in <== threshold;

    // 2. Ensure gpa <= 400 (max 4.00) and threshold <= 400
    component gpaMaxCheck = LessEqThan(10);
    gpaMaxCheck.in[0] <== gpa;
    gpaMaxCheck.in[1] <== 400;
    gpaMaxCheck.out === 1;

    component thresholdMaxCheck = LessEqThan(10);
    thresholdMaxCheck.in[0] <== threshold;
    thresholdMaxCheck.in[1] <== 400;
    thresholdMaxCheck.out === 1;

    // 3. Prove gpa >= threshold
    component gte = GreaterEqThan(10);
    gte.in[0] <== gpa;
    gte.in[1] <== threshold;
    gte.out === 1;

    // 4. Prove Poseidon(gpa, salt) === commitment anchored on-chain
    component hasher = Poseidon(2);
    hasher.inputs[0] <== gpa;
    hasher.inputs[1] <== salt;
    hasher.out === commitment;
}

component main {public [threshold, commitment]} = GpaThresholdProof();
