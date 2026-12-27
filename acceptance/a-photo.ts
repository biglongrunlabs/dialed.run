import samplePhotoBytes from "../test/fixtures/sample-photo.bin";

/**
The photo every driver puts on a piece or a kit: a real JPEG, since each is decoded and encoded again.
*/
export function aPhoto(): File {
  return new File([samplePhotoBytes], "run.jpg", { type: "image/jpeg" });
}
