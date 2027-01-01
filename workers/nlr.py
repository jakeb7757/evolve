"""Shared server-side NLR client for Django and the v2 worker."""
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from .config import NETWORK_CONFIG_BY_KEY

BASE_URL = "https://developer.nlr.gov/api/alt-fuel-stations/v1"


class ChargingImportError(RuntimeError):
    pass


class NLRChargingClient:
    def __init__(self, api_key: str, *, timeout: tuple[int, int] = (10, 120)):
        if not api_key:
            raise ChargingImportError(
                "NLR_API_KEY is required. Add it to the environment before refreshing."
            )
        self.api_key = api_key
        self.timeout = timeout
        self.session = requests.Session()
        retry = Retry(
            total=3,
            connect=3,
            read=3,
            backoff_factor=0.75,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset({"GET"}),
            respect_retry_after_header=True,
        )
        self.session.mount("https://", HTTPAdapter(max_retries=retry))

    def _get(self, path: str, *, params: dict | None = None) -> requests.Response:
        safe_params = dict(params or {})
        response = self.session.get(
            f"{BASE_URL}/{path}",
            params=safe_params,
            headers={"X-Api-Key": self.api_key},
            timeout=self.timeout,
            allow_redirects=False,
        )
        if response.is_redirect:
            raise ChargingImportError("Unexpected NLR redirect.")
        response.raise_for_status()
        return response

    def fetch_network_catalog(self) -> list[dict]:
        payload = self._get(
            "electric-networks.json",
            params={"country": "US", "include_inactive": "true"},
        ).json()
        if not isinstance(payload, list):
            raise ChargingImportError("NLR network catalog returned an unexpected shape.")
        return [item for item in payload if item.get("key") not in (None, "all")]

    def fetch_last_updated(self) -> str:
        payload = self._get("last-updated.json").json()
        value = payload.get("last_updated")
        if not value:
            raise ChargingImportError("NLR last-updated response did not contain a date.")
        return value

    def fetch_charging_units_csv(self, network_keys: list[str] | None = None) -> str:
        network_keys = network_keys or list(NETWORK_CONFIG_BY_KEY)
        response = self._get(
            "ev-charging-units.csv",
            params={
                "country": "US",
                "access": "public",
                "status": "E",
                "ev_charging_level": "dc_fast",
                "ev_network": ",".join(network_keys),
                "limit": "all",
            },
        )
        if not response.content.strip():
            raise ChargingImportError("NLR charging-unit export was empty.")
        return response.content.decode("utf-8-sig")
