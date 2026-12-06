package io.github.ymorningstar.codepulse

import com.intellij.ide.BrowserUtil
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.project.Project
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

internal object CodePulseBridge {
    private val client: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))
        .build()

    fun baseUrl(): String {
        val env = System.getenv("CODEPULSE_SERVER_URL")?.trim().orEmpty()
        return (if (env.isNotEmpty()) env else "http://127.0.0.1:4310").trimEnd('/')
    }

    fun triggerScan(project: Project, mode: String, label: String) {
        val basePath = project.basePath ?: return
        val name = project.name
        ApplicationManager.getApplication().executeOnPooledThread {
            try {
                val repoPayload = """{"name":"${escapeJson(name)}","localPath":"${escapeJson(basePath)}"}"""
                val regRes = postJson("/api/repos", repoPayload)
                val idMatch = Regex(""""id"\s*:\s*"([^"]+)"""").find(regRes)
                    ?: throw IllegalStateException("Could not parse repo id from CodePulse server")
                val repoId = idMatch.groupValues[1]
                val jobPayload = """{"repoId":"${escapeJson(repoId)}","target":"local_uncommitted","mode":"${escapeJson(mode)}"}"""
                postJson("/api/jobs", jobPayload)
                notify(project, "CodePulse $label queued. View progress at ${baseUrl()}", NotificationType.INFORMATION)
            } catch (ex: Exception) {
                notify(
                    project,
                    "CodePulse failed (${ex.message ?: "offline"}). Ensure Cockpit is running at ${baseUrl()}",
                    NotificationType.WARNING
                )
            }
        }
    }

    private fun postJson(path: String, json: String): String {
        val reqBuilder = HttpRequest.newBuilder()
            .uri(URI.create("${baseUrl()}$path"))
            .timeout(Duration.ofSeconds(15))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json))
        val token = System.getenv("CODEPULSE_AUTH_TOKEN")?.trim().orEmpty()
        if (token.isNotEmpty()) {
            reqBuilder.header("Authorization", "Bearer $token")
        }
        val res = client.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString())
        if (res.statusCode() !in 200..299) {
            throw IllegalStateException("HTTP ${res.statusCode()}")
        }
        return res.body()
    }

    private fun escapeJson(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"")

    private fun notify(project: Project, content: String, type: NotificationType) {
        ApplicationManager.getApplication().invokeLater {
            val group = NotificationGroupManager.getInstance().getNotificationGroup("CodePulse.Notifications")
            group?.createNotification("CodePulse", content, type)?.notify(project)
        }
    }
}

class ScanWorkspaceAction : AnAction() {
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        CodePulseBridge.triggerScan(project, "comprehensive", "Comprehensive Audit")
    }
}

class TestSuiteAuditAction : AnAction() {
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        CodePulseBridge.triggerScan(project, "test-suite", "Test Suite Audit")
    }
}

class OpenCockpitAction : AnAction() {
    override fun actionPerformed(e: AnActionEvent) {
        BrowserUtil.browse(CodePulseBridge.baseUrl())
    }
}
