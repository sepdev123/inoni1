export function shouldClearAuthSession(error, currentToken) {
  const requestToken = error.config?._fkamsAccessToken;
  return error.response?.status === 401
    && [
      'A valid access token is required.',
      'This account is no longer active. Sign in again.',
    ].includes(error.response?.data?.error)
    && Boolean(requestToken)
    && currentToken === requestToken;
}
