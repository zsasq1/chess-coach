/**
 * Что скачивает живой голос. Версии закреплены, а каждый файл сверяется с контрольной суммой:
 * если файл подменят, сайт его не примет.
 */
const SPEECH = "https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4";
const STRESS = "https://huggingface.co/ruaccent/accentuator/resolve/b78ae5ea1e62beaf138bed1865cd8c3b0b5ca855";

const file = (url: string, size: number, sha256: string) => ({ url, size, sha256 });

export const VOICE_FILES = {
  duration: file(`${SPEECH}/duration_predictor.int8.onnx`, 3700147, "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db"),
  text: file(`${SPEECH}/text_encoder.int8.onnx`, 36416150, "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff"),
  speech: file(`${SPEECH}/vector_estimator.int8.onnx`, 78400833, "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd"),
  sound: file(`${SPEECH}/vocoder.int8.onnx`, 25991073, "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152"),
  letters: file(`${SPEECH}/unicode_indexer.bin`, 262144, "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30"),
  voices: file(`${SPEECH}/voice.bin`, 517168, "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8"),
  stress: file(`${STRESS}/nn/nn_accent/model.onnx`, 803402, "4e393144e45626f6f1062a0784ef06f921b97321a8e7b87ac2a09a892286500a"),
  accents: file(`${STRESS}/dictionary/accents_nn.json.gz`, 845996, "8395664000b80c1afe09bfea3650945b0933482b8e3dee5bb9d429eb18c44935"),
  yo: file(`${STRESS}/dictionary/yo_words.json.gz`, 548914, "a19fa89a964a0691d9fe4ee384783e3934904891843d8f59a1c480d67947a82a"),
  homographs: file(`${STRESS}/dictionary/omographs.json.gz`, 219047, "04a9e81c68d65f65ba493fe0110f99e79087548c2beeec3032e2b66e28706f36"),
};

export type VoiceFile = keyof typeof VOICE_FILES;
export const VOICE_SIZE = Object.values(VOICE_FILES).reduce((sum, { size }) => sum + size, 0);
export const VOICE_CACHE = "voice-1";

/** Порядок голосов в voice.bin. */
export const VOICES = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"] as const;
export type VoiceName = (typeof VOICES)[number];
