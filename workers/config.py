from dataclasses import dataclass


@dataclass(frozen=True)
class NetworkConfig:
    key: str
    slug: str
    display_name: str | None = None
    short_name: str | None = None
    include_in_leaderboard: bool = True
    minimum_site_count: int | None = None
    notes: str = ""


INCLUDED_NETWORKS = (
    NetworkConfig("Tesla", "tesla-supercharger", "Tesla Supercharger", "Tesla"),
    NetworkConfig("Electrify America", "electrify-america"),
    NetworkConfig("eVgo Network", "evgo", "EVgo"),
    NetworkConfig("ChargePoint Network", "chargepoint", "ChargePoint"),
    NetworkConfig("IONNA", "ionna"),
    NetworkConfig("FCN", "francis-energy", "Francis Energy"),
    NetworkConfig("FLO", "flo"),
    NetworkConfig(
        "MERCEDES_BENZ",
        "mercedes-benz-high-power-charging",
        "Mercedes-Benz High-Power Charging",
        "Mercedes-Benz",
    ),
    NetworkConfig(
        "RIVIAN_ADVENTURE",
        "rivian-adventure-network",
        "Rivian Adventure Network",
        "Rivian",
        notes="Rivian Waypoints are intentionally excluded.",
    ),
    NetworkConfig("SHELL_RECHARGE", "shell-recharge", "Shell Recharge"),
    NetworkConfig("7CHARGE", "7charge", "7Charge"),
    NetworkConfig("FPLEV", "fpl-evolution", "FPL EVolution"),
    NetworkConfig("EVCS", "evcs"),
    NetworkConfig("RED_E", "red-e-charge", "Red E Charge"),
    NetworkConfig("WALMART", "walmart", "Walmart"),
)

NETWORK_CONFIG_BY_KEY = {network.key: network for network in INCLUDED_NETWORKS}
