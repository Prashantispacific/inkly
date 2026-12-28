import {
  applyAdaptiveFilterToPixels,
  computeAutoCropBounds,
  type CropBounds,
  type PixelFilterOptions,
} from '../engines/epaperCore';

export interface WorkerProcessRequest {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
  options: PixelFilterOptions & { autoCrop: boolean };
}

export interface WorkerProcessResponse {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
  cropBounds: CropBounds | null;
  detectedColorArtwork: boolean;
}

self.onmessage = (event: MessageEvent<WorkerProcessRequest>) => {
  const { id, width, height, buffer, options } = event.data;
  const data = new Uint8ClampedArray(buffer);
  const { detectedColorArtwork, usedAdaptiveInk } = applyAdaptiveFilterToPixels(
    data,
    width,
    height,
    options
  );
  const cropBounds = options.autoCrop
    ? computeAutoCropBounds(data, width, height, options.theme, usedAdaptiveInk)
    : null;

  const response: WorkerProcessResponse = {
    id,
    width,
    height,
    buffer: data.buffer,
    cropBounds,
    detectedColorArtwork,
  };
  (self as unknown as { postMessage: (msg: unknown, transfer: Transferable[]) => void }).postMessage(
    response,
    [data.buffer]
  );
};
