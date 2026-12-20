package com.networth.backend.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

import java.io.IOException;

/**
 * Serves the built Angular SPA from the jar (backend/src/main/resources/static,
 * populated by the bundle build) and implements the history-API fallback:
 * unknown non-/api paths return index.html so client-side routes
 * (/dashboard, /investments/growth, …) survive a page refresh.
 *
 * In dev mode the Angular server (ng serve, port 4200) proxies /api here and
 * serves the SPA itself, so this config is simply dormant (no static/ folder).
 */
@Configuration
public class SpaWebConfig implements WebMvcConfigurer {

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/**")
                .addResourceLocations("classpath:/static/")
                .resourceChain(true)
                .addResolver(new PathResourceResolver() {
                    @Override
                    protected Resource getResource(String resourcePath, Resource location)
                            throws IOException {
                        Resource requested = location.createRelative(resourcePath);
                        if (requested.exists() && requested.isReadable()) {
                            return requested;
                        }
                        // Never swallow unknown API paths — let them 404 properly.
                        if (resourcePath.startsWith("api/")) {
                            return null;
                        }
                        // SPA fallback: hand the router index.html.
                        return new ClassPathResource("static/index.html");
                    }
                });
    }
}