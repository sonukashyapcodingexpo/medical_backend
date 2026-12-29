import agoraToken from 'agora-token'

const { RtcRole, RtcTokenBuilder } = agoraToken as {
  RtcRole: { PUBLISHER: number; SUBSCRIBER: number }
  RtcTokenBuilder: {
    buildTokenWithUid: (
      appId: string,
      appCertificate: string,
      channelName: string,
      uid: number,
      role: number,
      tokenExpire: number,
      privilegeExpire: number,
    ) => string
  }
}

/** Build a real Agora RTC token (AccessToken2) for in-app audio/video. */
export function buildAgoraRtcToken(input: {
  appId: string
  appCertificate: string
  channelName: string
  uid: number
  ttlSeconds: number
}): string {
  // AccessToken2 expects seconds from issuance, not a Unix timestamp.
  const expire = input.ttlSeconds
  return RtcTokenBuilder.buildTokenWithUid(
    input.appId,
    input.appCertificate,
    input.channelName,
    input.uid,
    RtcRole.PUBLISHER,
    expire,
    expire,
  )
}
