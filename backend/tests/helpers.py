from fastapi.testclient import TestClient


class Client(TestClient):
    """TestClient that sends the CSRF header a browser app would."""
    def request(self, method, url, **kw):
        kw["headers"] = {**(kw.get("headers") or {}), "X-Requested-With": "agentcrm"}
        return super().request(method, url, **kw)
