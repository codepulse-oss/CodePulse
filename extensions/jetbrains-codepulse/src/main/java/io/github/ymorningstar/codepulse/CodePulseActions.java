package io.github.ymorningstar.codepulse;

import com.intellij.ide.BrowserUtil;
import com.intellij.notification.NotificationGroup;
import com.intellij.notification.NotificationGroupManager;
import com.intellij.notification.NotificationType;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.project.Project;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class CodePulseBridge {
    private static final HttpClient CLIENT = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))
        .build();
    private static final Pattern ID_PATTERN = Pattern.compile("\"id\"\\s*:\\s*\"([^\"]+)\"");

    private CodePulseBridge() {}

    static String baseUrl() {
        String env = System.getenv("CODEPULSE_SERVER_URL");
        String trimmed = env != null ? env.trim() : "";
        String url = trimmed.isEmpty() ? "http://127.0.0.1:4310" : trimmed;
        return url.replaceAll("/+$", "");
    }

    static void triggerScan(Project project, String mode, String label) {
        String basePath = project.getBasePath();
        if (basePath == null || basePath.isEmpty()) return;
        String projectName = project.getName();

        ApplicationManager.getApplication().executeOnPooledThread(() -> {
            try {
                String repoPayload = "{\"name\":\"" + escapeJson(projectName) + "\",\"localPath\":\"" + escapeJson(basePath) + "\"}";
                String regRes = postJson("/api/repos", repoPayload);
                Matcher matcher = ID_PATTERN.matcher(regRes);
                if (!matcher.find()) {
                    throw new IllegalStateException("Could not parse repo id from CodePulse server");
                }
                String repoId = matcher.group(1);
                String jobPayload = "{\"repoId\":\"" + escapeJson(repoId) + "\",\"target\":\"local_uncommitted\",\"mode\":\"" + escapeJson(mode) + "\"}";
                postJson("/api/jobs", jobPayload);
                notify(project, "CodePulse " + label + " queued. View progress at " + baseUrl(), NotificationType.INFORMATION);
            } catch (Exception ex) {
                String msg = ex.getMessage() != null ? ex.getMessage() : "offline";
                notify(
                    project,
                    "CodePulse failed (" + msg + "). Ensure Cockpit is running at " + baseUrl(),
                    NotificationType.WARNING
                );
            }
        });
    }

    private static String postJson(String apiPath, String json) throws Exception {
        HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl() + apiPath))
            .timeout(Duration.ofSeconds(15))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json));

        String token = System.getenv("CODEPULSE_AUTH_TOKEN");
        if (token != null && !token.trim().isEmpty()) {
            reqBuilder.header("Authorization", "Bearer " + token.trim());
        }

        HttpResponse<String> res = CLIENT.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() < 200 || res.statusCode() > 299) {
            throw new IllegalStateException("HTTP " + res.statusCode());
        }
        return res.body();
    }

    private static String escapeJson(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private static void notify(Project project, String content, NotificationType type) {
        ApplicationManager.getApplication().invokeLater(() -> {
            NotificationGroup group = NotificationGroupManager.getInstance().getNotificationGroup("CodePulse.Notifications");
            if (group != null) {
                group.createNotification("CodePulse", content, type).notify(project);
            }
        });
    }
}

public class CodePulseActions {
    public static final class ScanWorkspaceAction extends AnAction {
        @Override
        public void actionPerformed(AnActionEvent e) {
            Project project = e.getProject();
            if (project != null) {
                CodePulseBridge.triggerScan(project, "comprehensive", "Comprehensive Audit");
            }
        }
    }

    public static final class TestSuiteAuditAction extends AnAction {
        @Override
        public void actionPerformed(AnActionEvent e) {
            Project project = e.getProject();
            if (project != null) {
                CodePulseBridge.triggerScan(project, "test-suite", "Test Suite Audit");
            }
        }
    }

    public static final class OpenCockpitAction extends AnAction {
        @Override
        public void actionPerformed(AnActionEvent e) {
            BrowserUtil.browse(CodePulseBridge.baseUrl());
        }
    }
}
