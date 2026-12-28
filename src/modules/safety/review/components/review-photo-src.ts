/**
 * Where the Desk's photos are served: `routes/desk/review-photo.$.tsx`,
 * admin-only and 404 to everyone else (`reviewerPhotoResponse`). Not
 * `/feed/photo/`, which refuses a photo that is hidden or held.
 *
 * The route's own path must be a literal, so it cannot read this.
 */
export function reviewPhotoSrc(photoKey: string): string {
  return `/desk/review-photo/${photoKey}`;
}
