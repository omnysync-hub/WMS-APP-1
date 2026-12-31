import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { MAX_JOB_PHOTO_BYTES, uploadJobPhoto } from "@/services/jobsService";
import { downscaleJpegDataUrl } from "@/lib/photoDownscale";

/** Take or choose pictures. Returns [] when the person backs out. */
export async function pickPhotos(from: "camera" | "gallery", max: number): Promise<string[]> {
  const perm =
    from === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new Error(
      from === "camera"
        ? "The camera is blocked. Allow it in phone Settings, then try again."
        : "Photos are blocked. Allow them in phone Settings, then try again."
    );
  }
  const result =
    from === "camera"
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.5, allowsEditing: false })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.5,
          allowsMultipleSelection: max > 1,
          selectionLimit: max,
        });
  if (result.canceled) return [];
  return (result.assets ?? []).map((a) => a.uri).filter(Boolean).slice(0, max);
}

/** Big camera pictures are made smaller first, so papers stay readable and still upload. */
async function fitForUpload(uri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || typeof info.size !== "number" || info.size <= MAX_JOB_PHOTO_BYTES) return uri;
  if (!/\.jpe?g($|\?)/i.test(uri)) return uri;
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const small = downscaleJpegDataUrl(`data:image/jpeg;base64,${base64}`, 1600);
  const target = `${FileSystem.cacheDirectory}site-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  await FileSystem.writeAsStringAsync(target, small.slice(small.indexOf(",") + 1), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return target;
}

const uploaded = new Map<string, string>();

/** Upload pictures; one already sent is not sent twice when the form is retried. */
export async function uploadPhotos(uris: string[]): Promise<string[]> {
  const refs: string[] = [];
  for (const uri of uris) {
    let ref = uploaded.get(uri);
    if (!ref) {
      ref = await uploadJobPhoto(await fitForUpload(uri));
      uploaded.set(uri, ref);
    }
    refs.push(ref);
  }
  return refs;
}
