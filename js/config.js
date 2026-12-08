/**
 * Google sign-in settings. This is the only file you need to edit
 * to turn Drive saving on. A Client ID is public and safe to commit.
 * Leave GOOGLE_CLIENT_ID empty to play offline with no Google features.
 *
 * Setup steps are in the README, under "Google Drive".
 */
export const GOOGLE_CLIENT_ID = '1057652038968-qkqs8ogiin06rtlg2c64l1teik51ng5d.apps.googleusercontent.com';

/**
 * drive.file can only see files this app creates or opens.
 * The profile scopes are what let the page show the signed-in name and email.
 */
export const GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/drive.file',
].join(' ');

export const DRIVE_FOLDER_NAME = 'Jeopardy Games';

export function configuredClientId() {
  return typeof GOOGLE_CLIENT_ID === 'string' ? GOOGLE_CLIENT_ID.trim() : '';
}

/**
 * Temporary test relay. These Metered Open Relay credentials are public and
 * shared, and the service can shut them off. Google STUN stays first.
 * Swap the TURN server without a code change by opening the host as
 * ?turn=turn:host:443&tu=USER&tp=PASS (repeat turn= for more URLs).
 * A Cloudflare TURN worker is not set up.
 */
export const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

export function iceServersFromLocation(search = '') {
  const params = new URLSearchParams(search.startsWith('?') || search === '' ? search : `?${search}`);
  const turns = params.getAll('turn').map((value) => value.trim()).filter(Boolean);
  if (!turns.length) {
    return ICE_SERVERS.map((server) => ({
      ...server,
      urls: Array.isArray(server.urls) ? server.urls.slice() : server.urls,
    }));
  }
  return [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: turns, username: params.get('tu') || '', credential: params.get('tp') || '' },
  ];
}
