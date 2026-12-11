import { Share, Platform } from "react-native";
import { showAlert } from "./alert";
import { encodeId } from "./shortId";
import { postPath } from "./postSlug";
import { storyPath } from "./shortLinks";

const APP_BASE_URL = "https://afuchat.com";
const WATERMARK = "AfuChat · Connect Everyone, Everywhere";

type ShareablePost = { id: string; slug?: string | null; public_number?: number | null };

/** Short public URL for a post, article or video. */
export function getPostUrl(post: ShareablePost): string {
  return `${APP_BASE_URL}${postPath(post)}`;
}

export function getVideoUrl(post: ShareablePost): string {
  return `${APP_BASE_URL}${postPath(post)}`;
}

/** Short public link for one post inside a public channel (/<handle>/12399). */
export function getChannelPostUrl(handle: string, publicNumber: number | string): string {
  const clean = String(handle || "").trim().replace(/^@/, "");
  return `${APP_BASE_URL}/${encodeURIComponent(clean)}/${publicNumber}`;
}

export function getProfileUrl(handle: string): string {
  return `${APP_BASE_URL}/@${handle}`;
}

export async function sharePost(params: {
  postId: string;
  slug?: string | null;
  publicNumber?: number | null;
  authorName: string;
  content: string;
}) {
  const url = getPostUrl({ id: params.postId, slug: params.slug, public_number: params.publicNumber });
  const preview = params.content.length > 120 ? params.content.slice(0, 117) + "..." : params.content;
  const message =
    `${params.authorName} on AfuChat:\n"${preview}"\n\n${WATERMARK}\n${url}`;

  try {
    await Share.share(
      { message },
      { dialogTitle: "Share Post" }
    );
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareVideo(params: {
  postId: string;
  slug?: string | null;
  publicNumber?: number | null;
  authorName: string;
  caption?: string;
}) {
  const url = getVideoUrl({ id: params.postId, slug: params.slug, public_number: params.publicNumber });
  const preview = params.caption
    ? (params.caption.length > 120 ? params.caption.slice(0, 117) + "..." : params.caption)
    : "";
  const body = preview ? `\n"${preview}"` : "";
  const message = `${params.authorName} posted a video on AfuChat${body}\n\n${WATERMARK}\n${url}`;

  try {
    await Share.share(
      { message },
      { dialogTitle: "Share Video" }
    );
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareProfile(params: {
  handle: string;
  displayName: string;
  bio?: string | null;
}) {
  const url = getProfileUrl(params.handle);
  const intro = params.bio
    ? `${params.displayName} on AfuChat:\n"${params.bio.slice(0, 100)}"`
    : `Check out ${params.displayName} on AfuChat`;
  const message = `${intro}\n\n${WATERMARK}\n${url}`;

  try {
    await Share.share(
      { message },
      { dialogTitle: "Share Profile" }
    );
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareArticle(params: {
  postId: string;
  slug?: string | null;
  publicNumber?: number | null;
  authorName: string;
  title: string;
  excerpt?: string;
}) {
  const url = getPostUrl({ id: params.postId, slug: params.slug, public_number: params.publicNumber });
  const body = params.excerpt
    ? `"${params.excerpt.slice(0, 120)}${params.excerpt.length > 120 ? "..." : ""}"`
    : "";
  const message = `${params.authorName} wrote: ${params.title}${body ? "\n" + body : ""}\n\nRead on AfuChat · ${WATERMARK}\n${url}`;

  try {
    await Share.share(
      { message },
      { dialogTitle: "Share Article" }
    );
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareStory(params: {
  userName: string;
  userId: string;
  publicNumber?: number | null;
}) {
  // Short story number when the caller has one; older callers keep the encoded
  // owner link, which the viewer still opens.
  const url = `${APP_BASE_URL}${storyPath({
    user_id: params.userId,
    public_number: params.publicNumber,
  })}`;
  const message = `Watch ${params.userName}'s story on AfuChat\n\n${WATERMARK}\n${url}`;

  try {
    await Share.share(
      { message },
      { dialogTitle: "Share Story" }
    );
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export function getChannelUrl(channelId: string): string {
  return `${APP_BASE_URL}/channel/${channelId}`;
}

export function getGroupUrl(groupId: string): string {
  return `${APP_BASE_URL}/join/${groupId}`;
}

export function getCompanyUrl(slug: string): string {
  return `${APP_BASE_URL}/company/${slug}`;
}

export function getFreelanceUrl(listingId: string): string {
  return `${APP_BASE_URL}/freelance/${listingId}`;
}

export async function shareChannel(params: {
  channelId: string;
  name: string;
}) {
  const url = getChannelUrl(params.channelId);
  const message = `Follow ${params.name} on AfuChat\n\n${WATERMARK}\n${url}`;
  try {
    await Share.share({ message, title: params.name }, { dialogTitle: "Share Channel" });
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareGroup(params: {
  groupId: string;
  name: string;
}) {
  const url = getGroupUrl(params.groupId);
  const message = `Join ${params.name} on AfuChat\n\n${WATERMARK}\n${url}`;
  try {
    await Share.share({ message, title: params.name }, { dialogTitle: "Share Group" });
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareCompany(params: {
  slug: string;
  name: string;
  bio?: string | null;
}) {
  const url = getCompanyUrl(params.slug);
  const intro = params.bio
    ? `${params.name} on AfuChat:\n"${params.bio.slice(0, 100)}"`
    : `Check out ${params.name} on AfuChat`;
  const message = `${intro}\n\n${WATERMARK}\n${url}`;
  try {
    await Share.share({ message, title: params.name }, { dialogTitle: "Share Company" });
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}

export async function shareRedEnvelope(params: {
  envelopeId: string;
  senderName: string;
}) {
  const url = `${APP_BASE_URL}/red-envelope/${encodeId(params.envelopeId)}`;
  const message = `🧧 ${params.senderName} sent you a Red Envelope on AfuChat!\n\nOpen it before time runs out!\n\n${WATERMARK}\n${url}`;

  try {
    await Share.share(
      { message },
      { dialogTitle: "Share Red Envelope" }
    );
  } catch (e: any) {
    if (e?.message !== "User did not share") showAlert("Share failed", "Could not open share menu. Please try again.");
  }
}
