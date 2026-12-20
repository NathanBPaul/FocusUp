import data from "./references.bin";
import { loadIndex } from "./classifier.js";
import { createService } from "./service.js";

export default createService(loadIndex(new Uint8Array(data)), POLICY_VERSION);
