"""
NARZĘDZIA PROJEKTOWE – agent używa ich żeby pobierać dane z GitHub, Jira, Notion

Każde narzędzie (@tool) ma:
1. Nazwę (nazwa funkcji)
2. Opis (docstring) – agent czyta to żeby wiedzieć kiedy użyć narzędzia
3. Parametry (argumenty funkcji z typami) – agent wie co podać
4. Zwracaną wartość (string) – agent czyta wynik i używa go w odpowiedzi

To jest różnica między TOOL a CHAIN:
- Tool: agent wywołuje gdy POTRZEBUJE konkretnej informacji
- Chain: stała sekwencja kroków, zawsze wykonywana
"""

from langchain_core.tools import tool
from github import Github
from typing import Optional
import requests

from models.schemas import settings


# ============================================================
# GITHUB TOOLS
# ============================================================

@tool
def get_github_issues(state_filter: str = "open", limit: int = 10) -> str:
    """
    Pobierz issues z repozytorium GitHub.
    state_filter: 'open', 'closed', lub 'all'
    limit: ile issues pobrać (max 50)
    Używaj gdy pytanie dotyczy zadań, błędów lub statusu pracy w projekcie.
    """
    if not settings.github_token:
        return "GitHub token nie jest skonfigurowany."

    try:
        g      = Github(settings.github_token)
        repo   = g.get_repo(f"{settings.github_owner}/{settings.github_repo}")
        issues = list(repo.get_issues(state=state_filter))[:limit]

        if not issues:
            return f"Brak issues ({state_filter}) w repozytorium."

        lines = [f"📋 GitHub Issues ({state_filter}) – {len(issues)} wyników:"]
        for issue in issues:
            assignee = issue.assignee.login if issue.assignee else "nikt"
            labels   = ", ".join([l.name for l in issue.labels]) or "brak"
            lines.append(
                f"#{issue.number} [{issue.state.upper()}] {issue.title}\n"
                f"   Przypisany: {assignee} | Etykiety: {labels}"
            )
        return "\n".join(lines)
    except Exception as e:
        return f"❌ Błąd GitHub: {str(e)}"


@tool
def get_github_pull_requests(state_filter: str = "open") -> str:
    """
    Pobierz Pull Requesty z GitHub.
    state_filter: 'open', 'closed', lub 'all'
    Używaj gdy pytanie dotyczy code review, zmian w kodzie lub statusu PR-ów.
    """
    if not settings.github_token:
        return "GitHub token nie jest skonfigurowany."

    try:
        g    = Github(settings.github_token)
        repo = g.get_repo(f"{settings.github_owner}/{settings.github_repo}")
        prs  = list(repo.get_pulls(state=state_filter))[:10]

        if not prs:
            return f"Brak Pull Requestów ({state_filter})."

        lines = [f"🔀 Pull Requesty ({state_filter}):"]
        for pr in prs:
            days_open = (pr.updated_at and
                        (pr.updated_at - pr.created_at).days) or 0
            lines.append(
                f"PR #{pr.number}: {pr.title}\n"
                f"   Autor: {pr.user.login} | "
                f"Zmiany: +{pr.additions}/-{pr.deletions} linii"
            )
        return "\n".join(lines)
    except Exception as e:
        return f"❌ Błąd GitHub PR: {str(e)}"


@tool
def review_pull_request(pr_number: int) -> str:
    """
    Pobierz diff konkretnego Pull Requesta i przygotuj dane do code review.
    pr_number: numer PR (np. 47)
    Używaj gdy użytkownik prosi o review konkretnego PR lub chce zobaczyć zmiany kodu.
    """
    if not settings.github_token:
        return "GitHub token nie jest skonfigurowany."

    try:
        g    = Github(settings.github_token)
        repo = g.get_repo(f"{settings.github_owner}/{settings.github_repo}")
        pr   = repo.get_pull(pr_number)
        files = list(pr.get_files())[:10]  # max 10 plików

        lines = [f"🔍 PR #{pr_number}: {pr.title}",
                 f"Autor: {pr.user.login} | Status: {pr.state}",
                 f"Zmiany: +{pr.additions}/-{pr.deletions} linii w {len(files)} plikach",
                 "\n--- ZMIENIONE PLIKI ---"]

        for f in files:
            lines.append(f"\n📄 {f.filename} (+{f.additions}/-{f.deletions})")
            if f.patch:
                # Pokazujemy max 20 linii diffa żeby nie przepełnić kontekstu
                patch_lines = f.patch.split("\n")[:20]
                lines.extend(patch_lines)
                if len(f.patch.split("\n")) > 20:
                    lines.append("... (diff skrócony)")

        return "\n".join(lines)
    except Exception as e:
        return f"❌ Błąd pobierania PR: {str(e)}"


# ============================================================
# JIRA TOOLS
# ============================================================

@tool
def get_jira_sprint_status() -> str:
    """
    Pobierz status aktualnego sprintu z Jira.
    Używaj gdy pytanie dotyczy sprintu, jego postępu, velocity lub burndownu.
    """
    if not settings.jira_host or not settings.jira_api_token:
        return "Jira nie jest skonfigurowana."

    try:
        # Jira REST API v3 – podstawowe auth przez Base64(email:token)
        import base64
        credentials = base64.b64encode(
            f"{settings.jira_email}:{settings.jira_api_token}".encode()
        ).decode()

        headers = {
            "Authorization": f"Basic {credentials}",
            "Content-Type":  "application/json",
        }

        # JQL = Jira Query Language – jak SQL dla Jira
        jql = f'project = "{settings.jira_project_key}" AND sprint in openSprints()'
        url = f"https://{settings.jira_host}/rest/api/3/search"

        response = requests.get(
            url,
            headers=headers,
            params={"jql": jql, "maxResults": 50, "fields": "summary,status,assignee,priority"},
            timeout=10,
        )
        response.raise_for_status()
        data = response.json()

        issues = data.get("issues", [])
        if not issues:
            return "Brak aktywnego sprintu lub brak issues w sprincie."

        # Grupuj po statusie
        by_status: dict = {}
        for issue in issues:
            status = issue["fields"]["status"]["name"]
            by_status.setdefault(status, []).append(
                f"{issue['key']}: {issue['fields']['summary']}"
            )

        lines = [f"📊 Sprint Status ({len(issues)} issues):"]
        for status, items in by_status.items():
            lines.append(f"\n{status} ({len(items)}):")
            lines.extend([f"  • {item}" for item in items[:5]])
            if len(items) > 5:
                lines.append(f"  ... i {len(items) - 5} więcej")

        return "\n".join(lines)
    except Exception as e:
        return f"❌ Błąd Jira: {str(e)}"


@tool
def get_jira_blockers() -> str:
    """
    Pobierz blokery i issues o wysokim priorytecie z Jira.
    Używaj gdy pytanie dotyczy blokerów, ryzyk lub pilnych zadań.
    """
    if not settings.jira_host or not settings.jira_api_token:
        return "Jira nie jest skonfigurowana."

    try:
        import base64
        credentials = base64.b64encode(
            f"{settings.jira_email}:{settings.jira_api_token}".encode()
        ).decode()

        headers = {"Authorization": f"Basic {credentials}", "Content-Type": "application/json"}

        # JQL: issues z priorytetem Highest lub blokerem
        jql = (
            f'project = "{settings.jira_project_key}" '
            f'AND priority in (Highest, High) '
            f'AND status != Done '
            f'ORDER BY priority DESC'
        )

        response = requests.get(
            f"https://{settings.jira_host}/rest/api/3/search",
            headers=headers,
            params={"jql": jql, "maxResults": 10},
            timeout=10,
        )
        data = response.json()
        issues = data.get("issues", [])

        if not issues:
            return "✅ Brak blokerów ani issues wysokiego priorytetu."

        lines = [f"🚨 Blokery i high priority ({len(issues)}):"]
        for issue in issues:
            fields   = issue["fields"]
            assignee = (fields.get("assignee") or {}).get("displayName", "nikt")
            lines.append(
                f"• {issue['key']}: {fields['summary']}\n"
                f"  Priorytet: {fields['priority']['name']} | Przypisany: {assignee}"
            )
        return "\n".join(lines)
    except Exception as e:
        return f"❌ Błąd Jira blockers: {str(e)}"


# ============================================================
# NOTION TOOLS
# ============================================================

@tool
def search_notion(query: str) -> str:
    """
    Przeszukaj dokumenty i notatki w Notion.
    query: czego szukasz (np. 'specyfikacja API', 'meeting notes', 'roadmap')
    Używaj gdy pytanie dotyczy dokumentacji, specyfikacji lub notatek ze spotkań.
    """
    if not settings.notion_api_key:
        return "Notion nie jest skonfigurowany."

    try:
        response = requests.post(
            "https://api.notion.com/v1/search",
            headers={
                "Authorization":  f"Bearer {settings.notion_api_key}",
                "Notion-Version": "2022-06-28",
                "Content-Type":   "application/json",
            },
            json={"query": query, "page_size": 5},
            timeout=10,
        )
        data = response.json()
        results = data.get("results", [])

        if not results:
            return f"Nie znaleziono dokumentów Notion dla: '{query}'"

        lines = [f"📄 Notion – wyniki dla '{query}':"]
        for page in results:
            props = page.get("properties", {})
            # Tytuł może być w różnych property zależnie od konfiguracji Notion
            title_prop = (props.get("Name") or props.get("Title") or
                         props.get("title") or {})
            title_list = title_prop.get("title", [])
            title      = title_list[0]["plain_text"] if title_list else "Bez tytułu"
            url        = page.get("url", "")
            lines.append(f"• {title}\n  URL: {url}")

        return "\n".join(lines)
    except Exception as e:
        return f"❌ Błąd Notion: {str(e)}"
