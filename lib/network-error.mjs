// A refusal of access always wins over any local copy.
export function connectionFailure(error) {
 return error instanceof TypeError || error?.name === 'AbortError' || error?.name === 'TimeoutError' ||
  (error?.status === 408 || error?.status >= 500 && error.status < 600);
}
