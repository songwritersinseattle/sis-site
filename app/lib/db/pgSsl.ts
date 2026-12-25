import { PG_UTC_OPTIONS } from "@ballast-js/database";

// RDS's TLS certs chain to a region-specific self-signed root that Node's
// default trusted root store doesn't include — as of recent pg-connection-
// string versions, sslmode=require actually verifies the certificate
// chain (previously it didn't), so connecting without this fails with
// "self-signed certificate in certificate chain". The server itself sends
// its own intermediate ("Amazon RDS us-west-2 Subordinate CA...") during
// the handshake, so only the root needs to be trusted here — not the full
// regional bundle covering key types this instance doesn't use.
//
// Pinned to this one root deliberately: sis-infra's rds.tf sets
// ca_cert_identifier = "rds-ca-rsa2048-g1" explicitly so this can't
// silently drift if AWS ever changes the account-wide default CA. If that
// identifier ever changes, this cert needs to change with it — fetch the
// new one from https://truststore.pki.rds.amazonaws.com/us-west-2/us-west-2-bundle.pem
// and pick out the matching self-signed root (Subject == Issuer).
const RDS_US_WEST_2_ROOT_CA_RSA2048_G1 = `-----BEGIN CERTIFICATE-----
MIID/jCCAuagAwIBAgIQRiwspKyrO0xoxDgSkqLZczANBgkqhkiG9w0BAQsFADCB
lzELMAkGA1UEBhMCVVMxIjAgBgNVBAoMGUFtYXpvbiBXZWIgU2VydmljZXMsIElu
Yy4xEzARBgNVBAsMCkFtYXpvbiBSRFMxCzAJBgNVBAgMAldBMTAwLgYDVQQDDCdB
bWF6b24gUkRTIHVzLXdlc3QtMiBSb290IENBIFJTQTIwNDggRzExEDAOBgNVBAcM
B1NlYXR0bGUwIBcNMjEwNTI0MjE1OTAwWhgPMjA2MTA1MjQyMjU5MDBaMIGXMQsw
CQYDVQQGEwJVUzEiMCAGA1UECgwZQW1hem9uIFdlYiBTZXJ2aWNlcywgSW5jLjET
MBEGA1UECwwKQW1hem9uIFJEUzELMAkGA1UECAwCV0ExMDAuBgNVBAMMJ0FtYXpv
biBSRFMgdXMtd2VzdC0yIFJvb3QgQ0EgUlNBMjA0OCBHMTEQMA4GA1UEBwwHU2Vh
dHRsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAL53Jk3GsKiu+4bx
jDfsevWbwPCNJ3H08Zp7GWhvI3Tgi39opfHYv2ku2BKFjK8N2L6RvNPSR8yplv5j
Y0tK0U+XVNl8o0ibhqRDhbTuh6KL8CFINWYzAajuxFS+CF0U6c1Q3tXLBdALxA7l
FlXJ71QrP06W31kRe7kvgrvO7qWU3/OzUf9qYw4LSiR1/VkvvRCTqcVNw09clw/M
Jbw6FSgweN65M9j7zPbjGAXSHkXyxH1Erin2fa+B9PE4ZDgX9cp2C1DHewYJQL/g
SepwwcudVNRN1ibKH7kpMrgPnaNIVNx5sXVsTjk6q2ZqYw3SVHegltJpLy/cZReP
mlivF2kCAwEAAaNCMEAwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQUmTcQd6o1
CuS65MjBrMwQ9JJjmBwwDgYDVR0PAQH/BAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
AQAKSDSIzl956wVddPThf2VAzI8syw9ngSwsEHZvxVGHBvu5gg618rDyguVCYX9L
4Kw/xJrk6S3qxOS2ZDyBcOpsrBskgahDFIunzoRP3a18ARQVq55LVgfwSDQiunch
Bd05cnFGLoiLkR5rrkgYaP2ftn3gRBRaf0y0S3JXZ2XB3sMZxGxavYq9mfiEcwB0
LMTMQ1NYzahIeG6Jm3LqRqR8HkzP/Ztq4dT2AtSLvFebbNMiWqeqT7OcYp94HTYT
zqrtaVdUg9bwyAUCDgy0GV9RHDIdNAOInU/4LEETovrtuBU7Z1q4tcHXvN6Hd1H8
gMb0mCG5I393qW5hFsA/diFb
-----END CERTIFICATE-----`;

/**
 * pg.Pool/pg.Client accept both `connectionString` and top-level options
 * like `ssl` together in principle, but pg's ConnectionParameters
 * constructor (lib/connection-parameters.js) does
 * `Object.assign({}, config, parse(config.connectionString))` — the
 * connection string's own parsed fields land *last*, silently clobbering
 * an explicit `ssl` option with whatever `sslmode` in the URL produced
 * (verified empirically: passing both `connectionString` with
 * `sslmode=require` and an explicit `ssl: { ca }` still fails with
 * "self-signed certificate in certificate chain" — the `ca` never took
 * effect). Stripping `sslmode` from the string we actually connect with
 * avoids that clobbering, while `ssl` alone still fully determines TLS
 * behavior.
 *
 * Use as `new Pool({ ...pgConnectionOptions(url), max: 3 })` (or `Client`)
 * rather than passing `connectionString`/`ssl` separately.
 */
export function pgConnectionOptions(rawConnectionString: string): {
  connectionString: string;
  ssl?: { ca: string };
  options: string;
} {
  if (!rawConnectionString.includes("sslmode=")) {
    return { connectionString: rawConnectionString, ...PG_UTC_OPTIONS };
  }
  const url = new URL(rawConnectionString);
  url.searchParams.delete("sslmode");
  return {
    connectionString: url.toString(),
    ssl: { ca: RDS_US_WEST_2_ROOT_CA_RSA2048_G1 },
    ...PG_UTC_OPTIONS,
  };
}

// What the deployed migrator's pool is made with (see pgDatabase() in ballast.config.ts)
export default pgConnectionOptions;
