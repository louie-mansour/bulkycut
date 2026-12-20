export type Transcriber = {
  transcribe(audio: Audio): Promise<string>;
};

export type Audio = {
  data: Blob;
  fileName: string;
};
