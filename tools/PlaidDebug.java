import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;

/**
 * PlaidDebug — raw Plaid API calls for troubleshooting. Single file, zero
 * dependencies (JDK 11+):  java PlaidDebug.java &lt;command&gt; [args]
 *
 * Secrets come from ENVIRONMENT VARIABLES, never the command line:
 *   PLAID_CLIENT_ID   (required)
 *   PLAID_SECRET      (required)
 *   PLAID_BASE_URL    (optional — default https://production.plaid.com)
 *   PLAID_TOKEN       (optional — access/public token, avoids putting it
 *                      in the command line; a positional arg also works)
 *
 * Commands:
 *   institution                          verify the keys (/institutions/get)
 *   exchange   &lt;public_token&gt;            /item/public_token/exchange
 *   accounts     &lt;access_token&gt;          /accounts/get
 *   holdings     &lt;access_token&gt;          /investments/holdings/get
 *   transactions &lt;access_token&gt; [days]   /transactions/get (default 30 days)
 *   item         &lt;access_token&gt;          /item/get
 *
 * Output: HTTP status + pretty-printed raw JSON — exactly what Plaid says,
 * including error_code / error_message / request_id on failures.
 */
public class PlaidDebug {

    public static void main(String[] args) throws Exception {
        if (args.length < 1) { usage(); System.exit(1); }
        String cmd = args[0];
        String clientId = env("PLAID_CLIENT_ID");
        String secret = env("PLAID_SECRET");
        String base = System.getenv().getOrDefault("PLAID_BASE_URL", "https://production.plaid.com");
        String token = args.length > 1 ? args[1] : System.getenv("PLAID_TOKEN");

        HttpClient http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .build();

        switch (cmd) {
            case "institution" ->
                // /institutions/get requires count + offset + country_codes alongside auth
                call(http, base + "/institutions/get",
                     "{\"client_id\":\"" + esc(clientId) + "\",\"secret\":\"" + esc(secret)
                     + "\",\"count\":25,\"offset\":0,\"country_codes\":[\"US\"]}");
            case "exchange" -> {
                require(token, "public_token");
                call(http, base + "/item/public_token/exchange",
                     json("client_id", clientId, "secret", secret, "public_token", token));
            }
            case "accounts" -> {
                require(token, "access_token");
                call(http, base + "/accounts/get",
                     json("client_id", clientId, "secret", secret, "access_token", token));
            }
            case "holdings" -> {
                require(token, "access_token");
                call(http, base + "/investments/holdings/get",
                     json("client_id", clientId, "secret", secret, "access_token", token));
            }
            case "transactions" -> {
                require(token, "access_token");
                int days = args.length > 2 ? Integer.parseInt(args[2]) : 30;
                LocalDate end = LocalDate.now();
                LocalDate start = end.minusDays(days);
                call(http, base + "/transactions/get",
                     json("client_id", clientId, "secret", secret, "access_token", token,
                          "start_date", start.toString(), "end_date", end.toString()));
            }
            case "item" -> {
                require(token, "access_token");
                call(http, base + "/item/get",
                     json("client_id", clientId, "secret", secret, "access_token", token));
            }
            default -> { usage(); System.exit(1); }
        }
    }

    static void call(HttpClient http, String url, String body) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .timeout(Duration.ofSeconds(60))
                .build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        System.out.println("HTTP " + resp.statusCode() + "  POST " + url);
        System.out.println(pretty(resp.body()));
    }

    static String json(String... kv) {
        StringBuilder sb = new StringBuilder("{");
        for (int i = 0; i < kv.length; i += 2) {
            if (i > 0) sb.append(',');
            sb.append('"').append(esc(kv[i])).append("\":\"").append(esc(kv[i + 1])).append('"');
        }
        return sb.append('}').toString();
    }

    static String esc(String s) {
        return s == null ? "" : s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    static String require(String v, String name) {
        if (v == null || v.isBlank()) {
            System.err.println("Missing " + name + " — pass it as an argument or set PLAID_TOKEN");
            System.exit(1);
        }
        return v;
    }

    static String env(String name) {
        String v = System.getenv(name);
        if (v == null || v.isBlank()) {
            System.err.println("Missing environment variable " + name);
            System.exit(1);
        }
        return v;
    }

    static void usage() {
        System.err.println("""
            usage: java PlaidDebug.java <command> [args]
              institution                          verify the keys
              exchange <public_token>              exchange a public token
              accounts <access_token>              list accounts
              holdings <access_token>              investment holdings
              transactions <access_token> [days]   transactions (default 30 days)
              item <access_token>                  item info
            env: PLAID_CLIENT_ID, PLAID_SECRET required;
                 PLAID_BASE_URL (opt, default production), PLAID_TOKEN (opt)""");
    }

    /** Minimal JSON prettifier so raw Plaid responses are readable. */
    static String pretty(String json) {
        if (json == null || json.isEmpty()) return "";
        StringBuilder out = new StringBuilder();
        int indent = 0;
        boolean inString = false;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (inString) {
                out.append(c);
                if (c == '\\' && i + 1 < json.length()) out.append(json.charAt(++i));
                else if (c == '"') inString = false;
                continue;
            }
            switch (c) {
                case '"' -> { inString = true; out.append(c); }
                case '{', '[' -> {
                    out.append(c);
                    int j = i + 1;
                    while (j < json.length() && Character.isWhitespace(json.charAt(j))) j++;
                    if (j < json.length() && (json.charAt(j) == '}' || json.charAt(j) == ']')) {
                        out.append(json.charAt(j));
                        i = j;
                    } else {
                        indent++;
                        out.append('\n').append("  ".repeat(indent));
                    }
                }
                case '}', ']' -> {
                    indent = Math.max(0, indent - 1);
                    out.append('\n').append("  ".repeat(indent)).append(c);
                }
                case ',' -> out.append(c).append('\n').append("  ".repeat(indent));
                default -> out.append(c);
            }
        }
        return out.toString();
    }
}