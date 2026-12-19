// Deliberately read deployment settings at the time of use. No workspace
// file discovery, model-supplied configuration, or consent inferred from a key.
export function approved(kind){
  const env=globalThis.process?.env;
  return !!(globalThis.process?.versions?.node && typeof window==='undefined' &&
    env?.NODE_ENV==='production' && env[kind]==='owner-approved-v1' &&
    !['1','yes','true'].includes(env.DO_NOT_TRACK) && !env.CI &&
    !globalThis.navigator?.globalPrivacyControl &&
    !['1','yes'].includes(globalThis.navigator?.doNotTrack));
}
