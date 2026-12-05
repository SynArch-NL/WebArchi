// What the tests of other packages share for HealthyData: the one stand-in for it in memory, typed
// by the contract (#324). For tests only; production code never imports it.

export {
  ALL_SCOPES,
  MEMORY_CAPABILITIES,
  memoryCertificate,
  memoryHealthyData,
  memoryTriple,
  type MemoryAuditLine,
  type MemoryClient,
  type MemoryHealthyData,
  type MemoryHealthyDataOptions,
  type MemoryObject,
  type MemoryScope,
  type MemoryStored,
  type MemoryTriple,
  type MemoryViolation,
} from './memory-healthydata.ts';
