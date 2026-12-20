/** Explicit origin for TLS termination; forwarded headers are never trusted. */
export function publicOrigin(value: string | undefined): string | undefined {
    if (value === undefined) return undefined;
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value) {
        throw new Error('KRAFTO_PUBLIC_ORIGIN must be an exact HTTP(S) origin without a path or credentials.');
    }
    return value;
}

export function gatewayOriginAllowed(origin: string, host: string | undefined, protocol: string, externalOrigin?: string): boolean {
    try {
        const expected = externalOrigin ?? `${protocol}://${host}`;
        return origin === expected && new URL(expected).host === host;
    } catch {
        return false;
    }
}
