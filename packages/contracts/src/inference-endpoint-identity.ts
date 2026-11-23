// SPDX-License-Identifier: Apache-2.0
import { deepFreeze } from '@folklore/utils/deep-freeze';

export interface InferenceEndpointIdentity {
  readonly origin: string;
  readonly tlsSpkiSha256: readonly string[];
}

// Compiled into the enclave image so no signed policy can widen where inference requests go. The pins
// are every TLS leaf the provider serves for this host; changing them ships in an enclave release.
export const COMPILED_INFERENCE_ENDPOINT_IDENTITY: InferenceEndpointIdentity = deepFreeze({
  origin: 'https://inference.phala.com',
  tlsSpkiSha256: [
    '32a2825658a7377a37d6b6e854627dd16bdd8abd82353259884eac7866229ea7',
    '8bafb8e6ddc55e3e662b6385a2820494fc6e90c64688136860b1851a81b7ee06',
    '8e89a8a01e12098065037be187dcd2f03071dc1e7c9bb8527160f4c56ebc728f',
    'e5938a93cf6c0f7bbb7a342fe6cb537b44c3e4a7e7b27215f361af95841c60e1',
  ],
});
