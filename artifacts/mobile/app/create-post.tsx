/**
 * create-post.tsx — thin redirect to the canonical post composer.
 * Preserves the `prefill` param used by the chat "share AI result" flow, and
 * the music params used by "Share to feed" from the music player.
 */
import { Redirect, useLocalSearchParams } from "expo-router";

export default function CreatePostRedirect() {
  const { prefill, imageUrl, imageUrls, musicTrackId, musicTitle, musicArtist, musicCover } =
    useLocalSearchParams<{
      prefill?: string;
      imageUrl?: string;
      imageUrls?: string;
      musicTrackId?: string;
      musicTitle?: string;
      musicArtist?: string;
      musicCover?: string;
    }>();
  const params: Record<string, string> = {};
  if (prefill)  params.prefill  = prefill;
  if (imageUrls) params.imageUrls = imageUrls;
  else if (imageUrl) params.imageUrl = imageUrl;
  if (musicTrackId) params.musicTrackId = musicTrackId;
  if (musicTitle)   params.musicTitle   = musicTitle;
  if (musicArtist)  params.musicArtist  = musicArtist;
  if (musicCover)   params.musicCover   = musicCover;
  const href = Object.keys(params).length > 0
    ? ({ pathname: "/moments/create", params } as any)
    : "/moments/create";
  return <Redirect href={href} />;
}
