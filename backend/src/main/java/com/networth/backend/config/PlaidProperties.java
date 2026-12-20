package com.networth.backend.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "plaid")
public class PlaidProperties {

    private String baseUrl = "https://sandbox.plaid.com";
    private String clientId = "";
    private String clientSecret = "";
    private String clientName = "Net Worth Tracker";
    private String products = "transactions";
    /** Shared secret embedded in the webhook URL; blank = webhook disabled. */
    private String webhookToken = "";

    public String getBaseUrl() { return baseUrl; }
    public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }

    public String getClientId() { return clientId; }
    public void setClientId(String clientId) { this.clientId = clientId; }

    public String getClientSecret() { return clientSecret; }
    public void setClientSecret(String clientSecret) { this.clientSecret = clientSecret; }

    public String getClientName() { return clientName; }
    public void setClientName(String clientName) { this.clientName = clientName; }

    public String getProducts() { return products; }
    public void setProducts(String products) { this.products = products; }

    public String getWebhookToken() { return webhookToken; }
    public void setWebhookToken(String webhookToken) { this.webhookToken = webhookToken; }
}