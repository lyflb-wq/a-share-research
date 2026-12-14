#!/usr/bin/env python3
"""Independent, research-only quant layer for A-share market regimes and risk.

The module reads the existing DuckDB daily_bars table. It never changes the
production scanner, candidate scores, simulated portfolio, or trading rules.
Historical predictions are walk-forward filtered probabilities only.
"""
from __future__ import annotations

import argparse
import json
import math
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB = Path.home() / "ashare-data" / "history_db" / "ashare.duckdb"
DEFAULT_OUTPUT = ROOT / "reports" / "quant_research" / "market_regimes.json"
MAINBOARD_PREFIXES = ("600", "601", "603", "605", "000", "001", "002", "003")
FEATURES = ("equal_weight_return", "volatility_20d", "advance_ratio",
            "breadth_balance", "log_turnover_change")


class QuantDataError(RuntimeError):
    """Raised when source data is missing or unsuitable for model research."""


@dataclass
class GaussianHMM:
    """Small diagonal-Gaussian HMM with deterministic EM and filtering."""
    n_states: int
    means: np.ndarray
    variances: np.ndarray
    transition: np.ndarray
    initial: np.ndarray
    log_likelihood: float = float("-inf")
    converged: bool = False
    iterations: int = 0

    @staticmethod
    def _logsumexp(values: np.ndarray, axis: int | None = None) -> np.ndarray:
        maximum = np.max(values, axis=axis, keepdims=True)
        safe = np.where(np.isfinite(maximum), maximum, 0.0)
        result = safe + np.log(np.sum(np.exp(values - safe), axis=axis, keepdims=True) + 1e-300)
        if axis is not None:
            result = np.squeeze(result, axis=axis)
        return result

    @classmethod
    def _emission(cls, x: np.ndarray, means: np.ndarray, variances: np.ndarray) -> np.ndarray:
        v = np.maximum(variances, 1e-5)
        delta = x[:, None, :] - means[None, :, :]
        return -0.5 * (np.sum(np.log(2 * np.pi * v)[None, :, :] + delta * delta / v[None, :, :], axis=2))

    @classmethod
    def _forward_backward(cls, log_emission: np.ndarray, transition: np.ndarray,
                          initial: np.ndarray) -> tuple[np.ndarray, np.ndarray, float]:
        t_count, k = log_emission.shape
        log_a = np.log(np.maximum(transition, 1e-12))
        log_pi = np.log(np.maximum(initial, 1e-12))
        alpha = np.empty((t_count, k))
        alpha[0] = log_pi + log_emission[0]
        for t in range(1, t_count):
            alpha[t] = log_emission[t] + cls._logsumexp(alpha[t-1][:, None] + log_a, axis=0)
        ll = float(cls._logsumexp(alpha[-1], axis=0))
        beta = np.zeros((t_count, k))
        for t in range(t_count - 2, -1, -1):
            beta[t] = cls._logsumexp(log_a + log_emission[t+1][None, :] + beta[t+1][None, :], axis=1)
        gamma_log = alpha + beta
        gamma_log -= cls._logsumexp(gamma_log, axis=1)[:, None]
        gamma = np.exp(gamma_log)
        xi_sum = np.zeros((k, k))
        for t in range(t_count - 1):
            log_xi = alpha[t][:, None] + log_a + log_emission[t+1][None, :] + beta[t+1][None, :]
            log_xi -= cls._logsumexp(log_xi.reshape(-1), axis=0)
            xi_sum += np.exp(log_xi)
        return gamma, xi_sum, ll

    @classmethod
    def fit(cls, values: np.ndarray, n_states: int, max_iter: int = 100,
            tolerance: float = 1e-4, seed: int = 17) -> "GaussianHMM":
        x = np.asarray(values, dtype=float)
        if x.ndim != 2 or len(x) < max(60, n_states * 15) or not np.isfinite(x).all():
            raise ValueError("HMM requires at least max(60, states*15) finite feature rows")
        if n_states < 2 or n_states > 4:
            raise ValueError("n_states must be 2, 3, or 4")
        rng = np.random.default_rng(seed)
        k, d = n_states, x.shape[1]
        # Deterministic quantile initialization on the volatility feature.
        order = np.argsort(x[:, min(1, d - 1)])
        labels = np.empty(len(x), dtype=int)
        labels[order] = np.minimum(k - 1, np.arange(len(x)) * k // len(x))
        means = np.vstack([x[labels == j].mean(axis=0) for j in range(k)])
        global_var = np.maximum(np.var(x, axis=0), 1e-3)
        variances = np.vstack([np.maximum(x[labels == j].var(axis=0), global_var * 0.15)
                               for j in range(k)])
        transition = np.full((k, k), 0.05 / max(1, k - 1))
        np.fill_diagonal(transition, 0.95)
        transition /= transition.sum(axis=1, keepdims=True)
        initial = np.full(k, 1 / k)
        previous = -np.inf
        model = cls(k, means, variances, transition, initial)
        for iteration in range(1, max_iter + 1):
            emission = cls._emission(x, means, variances)
            gamma, xi_sum, ll = cls._forward_backward(emission, transition, initial)
            weights = gamma.sum(axis=0) + 1e-12
            means = (gamma.T @ x) / weights[:, None]
            for j in range(k):
                delta = x - means[j]
                variances[j] = np.maximum((gamma[:, j, None] * delta * delta).sum(axis=0) / weights[j], 1e-4)
            transition = xi_sum + 1e-3
            transition /= transition.sum(axis=1, keepdims=True)
            initial = np.maximum(gamma[0], 1e-8)
            initial /= initial.sum()
            model = cls(k, means, variances, transition, initial, ll, False, iteration)
            if np.isfinite(previous) and abs(ll - previous) <= tolerance * (1 + abs(previous)):
                model.converged = True
                break
            previous = ll
        # Canonicalize state indices by volatility feature for stable interpretation.
        vol_idx = min(1, d - 1)
        permutation = np.argsort(model.means[:, vol_idx])
        inverse = np.argsort(permutation)
        model.means = model.means[permutation]
        model.variances = model.variances[permutation]
        model.transition = model.transition[np.ix_(permutation, permutation)]
        model.initial = model.initial[permutation]
        model.initial /= model.initial.sum()
        return model

    def filtered_probabilities(self, values: np.ndarray,
                               prior: np.ndarray | None = None) -> np.ndarray:
        x = np.asarray(values, dtype=float)
        if x.ndim != 2 or x.shape[1] != self.means.shape[1] or not np.isfinite(x).all():
            raise ValueError("prediction features do not match fitted HMM")
        result = np.empty((len(x), self.n_states))
        has_prior = prior is not None
        probability = self.initial.copy() if prior is None else np.asarray(prior, dtype=float).copy()
        probability /= probability.sum()
        for i, row in enumerate(x):
            # The initial distribution already describes the first training
            # observation. A supplied posterior is from the prior date and
            # must transition before observing the next date.
            if has_prior or i > 0:
                probability = probability @ self.transition
            log_likelihood = self._emission(row[None, :], self.means, self.variances)[0]
            log_probability = np.log(np.maximum(probability, 1e-300)) + log_likelihood
            log_probability -= self._logsumexp(log_probability, axis=0)
            probability = np.exp(log_probability)
            result[i] = probability
        return result


def load_market_features(db_path: Path, start_date: str | None = None) -> pd.DataFrame:
    """Build market-level daily features from main-board daily_bars only."""
    if not db_path.exists():
        raise QuantDataError(f"DuckDB not found: {db_path}")
    try:
        import duckdb
        con = duckdb.connect(str(db_path), read_only=True)
        try:
            columns = {row[0] for row in con.execute("DESCRIBE daily_bars").fetchall()}
            required = {"code", "trade_date", "close", "amount"}
            missing = required - columns
            if missing:
                raise QuantDataError(f"daily_bars missing columns: {sorted(missing)}")
            where = "WHERE CAST(trade_date AS DATE) >= CAST(? AS DATE)" if start_date else ""
            params = [start_date] if start_date else []
            bars = con.execute(
                f"SELECT code, CAST(trade_date AS DATE) AS trade_date, close, amount FROM daily_bars {where} ORDER BY CAST(trade_date AS DATE), code",
                params,
            ).df()
        finally:
            con.close()
    except QuantDataError:
        raise
    except Exception as exc:
        raise QuantDataError(f"Unable to read daily_bars: {exc}") from exc
    if bars.empty:
        raise QuantDataError("daily_bars returned no rows")
    bars["ticker"] = bars["code"].astype(str).str.extract(r"(\d{6})", expand=False)
    bars = bars[bars["ticker"].str.startswith(MAINBOARD_PREFIXES, na=False)].copy()
    bars["trade_date"] = pd.to_datetime(bars["trade_date"], errors="coerce")
    bars["close"] = pd.to_numeric(bars["close"], errors="coerce")
    bars["amount"] = pd.to_numeric(bars["amount"], errors="coerce")
    bars = bars.dropna(subset=["trade_date", "ticker", "close"])
    bars = bars[bars["close"] > 0].sort_values(["ticker", "trade_date"])
    bars["previous_stock_date"] = bars.groupby("ticker", sort=False)["trade_date"].shift(1)
    bars["return"] = bars.groupby("ticker", sort=False)["close"].pct_change()
    market_dates = sorted(bars["trade_date"].dropna().unique())
    previous_market_date = {market_dates[i]: market_dates[i - 1] for i in range(1, len(market_dates))}
    bars["expected_previous_date"] = bars["trade_date"].map(previous_market_date)
    # Exclude resumed stocks whose last observation predates the immediately
    # previous market session; otherwise a multi-day gap is misclassified as
    # a one-day return and distorts breadth and equal-weight market returns.
    bars = bars[bars["previous_stock_date"] == bars["expected_previous_date"]]
    bars = bars.replace([np.inf, -np.inf], np.nan).dropna(subset=["return"])
    if bars.empty:
        raise QuantDataError("No valid main-board daily returns after cleaning")
    grouped = bars.groupby("trade_date", sort=True)
    daily = grouped.agg(
        equal_weight_return=("return", "mean"),
        advance_ratio=("return", lambda x: float((x > 0).mean())),
        decline_ratio=("return", lambda x: float((x < 0).mean())),
        total_turnover=("amount", "sum"),
        symbols=("ticker", "nunique"),
    )
    daily["breadth_balance"] = daily["advance_ratio"] - daily["decline_ratio"]
    daily["volatility_20d"] = daily["equal_weight_return"].rolling(20, min_periods=15).std(ddof=1)
    daily["log_turnover_change"] = np.log(daily["total_turnover"].where(daily["total_turnover"] > 0)).diff()
    daily = daily.replace([np.inf, -np.inf], np.nan).dropna(subset=list(FEATURES))
    daily.index.name = "trade_date"
    if len(daily) < 300:
        raise QuantDataError(f"Only {len(daily)} usable market feature rows; at least 300 required")
    return daily


def _standardize(train: np.ndarray, values: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    mean = train.mean(axis=0)
    scale = train.std(axis=0, ddof=1)
    scale = np.where(scale < 1e-8, 1.0, scale)
    return (train - mean) / scale, (values - mean) / scale, mean, scale


def walk_forward_hmm(features: pd.DataFrame, n_states: int = 3,
                     train_window: int = 756, refit_every: int = 21,
                     min_train: int = 300) -> pd.DataFrame:
    """Produce out-of-sample filtered probabilities; fit only on prior observations."""
    x = features.loc[:, FEATURES].to_numpy(dtype=float)
    dates = pd.to_datetime(features.index)
    if len(x) <= min_train:
        raise ValueError("Not enough observations for walk-forward HMM")
    output: list[dict[str, Any]] = []
    cursor = min_train
    while cursor < len(x):
        train_start = max(0, cursor - train_window)
        train_raw = x[train_start:cursor]
        mean = train_raw.mean(axis=0)
        scale = train_raw.std(axis=0, ddof=1)
        scale = np.where(scale < 1e-8, 1.0, scale)
        train = (train_raw - mean) / scale
        model = GaussianHMM.fit(train, n_states=n_states)
        end = min(len(x), cursor + refit_every)
        # Carry the filtered posterior at the training cutoff into the next block.
        # This preserves the HMM state continuity without consulting future rows.
        prior = model.filtered_probabilities(train)[-1]
        block = (x[cursor:end] - mean) / scale
        probabilities = model.filtered_probabilities(block, prior=prior)
        for offset, probs in enumerate(probabilities):
            row = {
                "trade_date": dates[cursor + offset].date().isoformat(),
                "state_probabilities": probs.tolist(),
                "dominant_state": int(np.argmax(probs)),
                "training_start": dates[train_start].date().isoformat(),
                "training_end": dates[cursor - 1].date().isoformat(),
                "is_out_of_sample": True,
                "signal_available": "after_market_close",
                "earliest_execution_date": dates[cursor + offset + 1].date().isoformat() if cursor + offset + 1 < len(dates) else None,
                "model_states": n_states,
                "model_converged": model.converged,
                "model_iterations": model.iterations,
                "training_log_likelihood": float(model.log_likelihood),
            }
            if offset == 0:
                row["transition_matrix"] = model.transition.tolist()
                row["state_feature_means_standardized"] = model.means.tolist()
            for j, value in enumerate(probs):
                row[f"state_{j}_probability"] = float(value)
            output.append(row)
        cursor = end
    return pd.DataFrame(output)


def fit_garch11(returns: np.ndarray, forecast_days: tuple[int, ...] = (5, 20)) -> dict[str, Any]:
    """Fit Gaussian GARCH(1,1) by maximum likelihood and forecast conditional variance."""
    r = np.asarray(returns, dtype=float)
    r = r[np.isfinite(r)]
    if len(r) < 250:
        raise ValueError("GARCH(1,1) requires at least 250 finite daily returns")
    # Work in percentage points to improve numerical conditioning.
    y = r * 100.0
    variance = max(float(np.var(y, ddof=1)), 1e-6)
    try:
        from scipy.optimize import minimize
    except ImportError as exc:
        raise RuntimeError("GARCH fitting requires scipy; install requirements.txt") from exc

    def objective(params: np.ndarray) -> float:
        omega, alpha, beta = params
        h = variance
        total = 0.0
        for value in y:
            # Likelihood of today's return uses variance conditional on prior data.
            h = max(h, 1e-10)
            total += 0.5 * (math.log(2 * math.pi) + math.log(h) + value * value / h)
            h = max(omega + alpha * (value * value) + beta * h, 1e-10)
        return total

    result = minimize(
        objective,
        x0=np.array([variance * 0.05, 0.08, 0.88]),
        method="SLSQP",
        bounds=[(1e-8, variance), (1e-5, 0.35), (1e-5, 0.995)],
        constraints=[{"type": "ineq", "fun": lambda p: 0.999 - p[1] - p[2]}],
        options={"maxiter": 500, "ftol": 1e-9},
    )
    if not result.success or not np.isfinite(result.fun):
        raise RuntimeError(f"GARCH optimizer did not converge: {result.message}")
    omega, alpha, beta = map(float, result.x)
    # After consuming the final observation, h is the next-session variance forecast.
    h = variance
    for value in y:
        h = omega + alpha * value * value + beta * h
    forecasts = {}
    for horizon in forecast_days:
        if horizon < 1:
            raise ValueError("forecast horizons must be positive")
        current = h
        path = []
        unconditional = omega / max(1e-9, 1 - alpha - beta)
        for step in range(horizon):
            if step > 0:
                current = omega + (alpha + beta) * current
            path.append(current)
        forecasts[str(horizon)] = {
            "annualized_volatility_pct": float(math.sqrt(np.mean(path)) * math.sqrt(252)),
            "cumulative_volatility_pct": float(math.sqrt(sum(path))),
        }
    return {
        "omega": omega, "alpha": alpha, "beta": beta,
        "persistence": alpha + beta,
        "unconditional_variance_pct2": unconditional,
        "last_conditional_variance_pct2": float(h),
        "forecasts": forecasts,
        "optimizer_success": bool(result.success),
        "observations": int(len(y)),
    }


def walk_forward_garch(returns: np.ndarray, dates: pd.Index, train_window: int = 756,
                       refit_every: int = 21, min_train: int = 300) -> pd.DataFrame:
    """One-step-ahead GARCH forecasts using only returns known before each date.

    Parameters are re-estimated every refit_every observations. Within each
    block, the conditional variance is updated using the newly observed prior
    return before forecasting the next session.
    """
    values = np.asarray(returns, dtype=float)
    date_values = pd.to_datetime(dates)
    if len(values) != len(date_values):
        raise ValueError("returns and dates must have equal length")
    if len(values) <= min_train:
        raise ValueError("not enough observations for walk-forward GARCH")
    output: list[dict[str, Any]] = []
    cursor = min_train
    while cursor < len(values):
        start = max(0, cursor - train_window)
        train = values[start:cursor]
        fitted = fit_garch11(train)
        omega, alpha, beta = fitted["omega"], fitted["alpha"], fitted["beta"]
        # fit_garch11 returns h_(T+1), already conditioned on the final
        # training return. Do not apply that return a second time.
        previous_variance = fitted["last_conditional_variance_pct2"]
        end = min(len(values), cursor + refit_every)
        for idx in range(cursor, end):
            one_step_variance = max(previous_variance, 1e-10)
            horizon_variances = []
            expected_variance = one_step_variance
            for horizon in range(1, 21):
                if horizon > 1:
                    expected_variance = omega + (alpha + beta) * expected_variance
                horizon_variances.append(expected_variance)
            forecast_5d = math.sqrt(sum(horizon_variances[:5]))
            forecast_20d = math.sqrt(sum(horizon_variances[:20]))
            output.append({
                "trade_date": date_values[idx].date().isoformat(),
                "forecast_origin": date_values[idx - 1].date().isoformat(),
                "forecast_annualized_volatility_pct": math.sqrt(one_step_variance) * math.sqrt(252),
                "forecast_5d_cumulative_volatility_pct": forecast_5d,
                "forecast_20d_cumulative_volatility_pct": forecast_20d,
                "training_start": date_values[start].date().isoformat(),
                "training_end": date_values[cursor - 1].date().isoformat(),
                "is_out_of_sample": True,
                "alpha": alpha, "beta": beta, "persistence": alpha + beta,
            })
            # Today's observed return updates tomorrow's conditional variance.
            observed_return_pct = float(values[idx] * 100.0)
            previous_variance = max(omega + alpha * observed_return_pct ** 2 + beta * one_step_variance, 1e-10)
        cursor = end
    return pd.DataFrame(output)


def add_garch_realized_labels(predictions: pd.DataFrame, returns: np.ndarray,
                              dates: pd.Index) -> pd.DataFrame:
    """Attach forward realized-volatility labels for evaluation, never for signals."""
    result = predictions.copy()
    values = np.asarray(returns, dtype=float)
    date_to_index = {pd.Timestamp(d).date().isoformat(): i for i, d in enumerate(pd.to_datetime(dates))}
    labels_5, labels_20, baseline_5, baseline_20 = [], [], [], []
    for trade_date in result["trade_date"]:
        idx = date_to_index[trade_date]
        next5 = values[idx:min(len(values), idx + 5)]
        next20 = values[idx:min(len(values), idx + 20)]
        prior20 = values[max(0, idx - 20):idx]
        labels_5.append(float(np.std(next5, ddof=1) * math.sqrt(len(next5)) * 100) if len(next5) >= 5 else None)
        labels_20.append(float(np.std(next20, ddof=1) * math.sqrt(len(next20)) * 100) if len(next20) >= 20 else None)
        hist_vol = float(np.std(prior20, ddof=1) * 100) if len(prior20) >= 20 else None
        baseline_5.append(hist_vol * math.sqrt(5) if hist_vol is not None else None)
        baseline_20.append(hist_vol * math.sqrt(20) if hist_vol is not None else None)
    result["evaluation_realized_5d_volatility_pct"] = labels_5
    result["evaluation_realized_20d_volatility_pct"] = labels_20
    result["baseline_5d_volatility_forecast_pct"] = baseline_5
    result["baseline_20d_volatility_forecast_pct"] = baseline_20
    return result


def evaluate_garch_forecasts(predictions: pd.DataFrame) -> dict[str, Any]:
    """Compare GARCH forecasts with a trailing-20-session volatility baseline."""
    metrics: dict[str, Any] = {}
    for horizon in (5, 20):
        actual = pd.to_numeric(predictions[f"evaluation_realized_{horizon}d_volatility_pct"], errors="coerce")
        model = pd.to_numeric(predictions[f"forecast_{horizon}d_cumulative_volatility_pct"], errors="coerce")
        baseline = pd.to_numeric(predictions[f"baseline_{horizon}d_volatility_forecast_pct"], errors="coerce")
        valid_model = actual.notna() & model.notna()
        valid_base = actual.notna() & baseline.notna()
        def score(a: pd.Series, p: pd.Series, mask: pd.Series) -> dict[str, Any]:
            if not mask.any():
                return {"samples": 0, "mae": None, "rmse": None, "bias": None}
            error = p[mask] - a[mask]
            return {
                "samples": int(mask.sum()),
                "mae": float(error.abs().mean()),
                "rmse": float(np.sqrt((error ** 2).mean())),
                "bias": float(error.mean()),
            }
        metrics[f"{horizon}d"] = {
            "garch": score(actual, model, valid_model),
            "trailing_20d_baseline": score(actual, baseline, valid_base),
        }
    return metrics


def summarize_regimes(features: pd.DataFrame, predictions: pd.DataFrame) -> list[dict[str, Any]]:
    """Describe states and evaluate returns strictly after each after-close signal."""
    if predictions.empty:
        return []
    market = features.copy()
    market.index = pd.to_datetime(market.index)
    pred = predictions.set_index(pd.to_datetime(predictions["trade_date"]))
    common = market.join(pred[["dominant_state"]], how="inner")
    returns = market["equal_weight_return"].to_numpy(dtype=float)
    date_positions = {pd.Timestamp(d): i for i, d in enumerate(market.index)}
    positions = np.array([date_positions[d] for d in common.index], dtype=int)
    forward_5, forward_20, vol_5, vol_20 = [], [], [], []
    for position in positions:
        r5 = returns[position + 1:position + 6]
        r20 = returns[position + 1:position + 21]
        forward_5.append(float(np.prod(1 + r5) - 1) if len(r5) == 5 else np.nan)
        forward_20.append(float(np.prod(1 + r20) - 1) if len(r20) == 20 else np.nan)
        vol_5.append(float(np.std(r5, ddof=1) * math.sqrt(5)) if len(r5) == 5 else np.nan)
        vol_20.append(float(np.std(r20, ddof=1) * math.sqrt(20)) if len(r20) == 20 else np.nan)
    common = common.copy()
    common["forward_5d_return"] = forward_5
    common["forward_20d_return"] = forward_20
    common["forward_5d_volatility"] = vol_5
    common["forward_20d_volatility"] = vol_20
    summaries = []
    for state, group in common.groupby("dominant_state"):
        f5 = group["forward_5d_return"].dropna()
        f20 = group["forward_20d_return"].dropna()
        summaries.append({
            "state": int(state),
            "observations": int(len(group)),
            "mean_daily_return_pct": float(group["equal_weight_return"].mean() * 100),
            "annualized_realized_volatility_pct": float(group["equal_weight_return"].std(ddof=1) * math.sqrt(252) * 100),
            "mean_advance_ratio_pct": float(group["advance_ratio"].mean() * 100),
            "mean_breadth_balance_pct": float(group["breadth_balance"].mean() * 100),
            "mean_symbols": float(group["symbols"].mean()),
            "forward_5d_samples": int(len(f5)),
            "mean_forward_5d_return_pct": float(f5.mean() * 100) if len(f5) else None,
            "positive_forward_5d_rate_pct": float((f5 > 0).mean() * 100) if len(f5) else None,
            "mean_forward_5d_realized_volatility_pct": float(group["forward_5d_volatility"].mean() * 100) if group["forward_5d_volatility"].notna().any() else None,
            "forward_20d_samples": int(len(f20)),
            "mean_forward_20d_return_pct": float(f20.mean() * 100) if len(f20) else None,
            "positive_forward_20d_rate_pct": float((f20 > 0).mean() * 100) if len(f20) else None,
            "mean_forward_20d_realized_volatility_pct": float(group["forward_20d_volatility"].mean() * 100) if group["forward_20d_volatility"].notna().any() else None,
        })
    return summaries


def dataframe_records_json_safe(frame: pd.DataFrame) -> list[dict[str, Any]]:
    """Convert pandas records to strict JSON values (NaN/NaT -> null)."""
    cleaned = frame.astype(object).where(pd.notna(frame), None)
    records = cleaned.to_dict(orient="records")
    for row in records:
        for key, value in row.items():
            if isinstance(value, np.generic):
                row[key] = value.item()
    return records


def run(args: argparse.Namespace) -> dict[str, Any]:
    features = load_market_features(Path(args.db_path).expanduser(), args.start_date)
    state_counts = (2, 3, 4) if not args.single_state else (args.states,)
    hmm_runs = {
        str(count): walk_forward_hmm(features, count, args.train_window, args.refit_every, args.min_train)
        for count in state_counts
    }
    predictions = hmm_runs[str(args.states)]
    hmm_comparison = {
        count: {
            "prediction_rows": int(len(frame)),
            "converged_rate_pct": float(frame["model_converged"].mean() * 100) if len(frame) else None,
            "mean_training_log_likelihood": float(frame["training_log_likelihood"].mean()) if len(frame) else None,
            "regime_summaries": summarize_regimes(features, frame),
        }
        for count, frame in hmm_runs.items()
    }
    market_returns = features["equal_weight_return"].to_numpy()
    garch = fit_garch11(market_returns)
    garch_predictions = walk_forward_garch(market_returns, features.index, args.train_window, args.refit_every, args.min_train)
    garch_predictions = add_garch_realized_labels(garch_predictions, market_returns, features.index)
    regimes = summarize_regimes(features, predictions)
    garch_evaluation = evaluate_garch_forecasts(garch_predictions)
    result = {
        "schema_version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "research_only": True,
        "production_rules_changed": False,
        "data": {
            "source": "local DuckDB daily_bars",
            "database": str(Path(args.db_path).expanduser()),
            "start_date": features.index.min().date().isoformat(),
            "end_date": features.index.max().date().isoformat(),
            "feature_rows": int(len(features)),
            "feature_names": list(FEATURES),
            "universe": "沪深主板代码前缀；基于本地 daily_bars 可用数据",
            "price_basis": "project daily_bars front-adjusted close series (adjustflag=2); do not mix with unadjusted valuation_daily prices",
        },
        "hmm": {
            "states": args.states,
            "train_window": args.train_window,
            "refit_every": args.refit_every,
            "probability_type": "walk-forward filtered probability",
            "future_data_used_for_prediction": False,
            "predictions": dataframe_records_json_safe(predictions),
            "regime_summaries": regimes,
            "state_count_comparison": hmm_comparison,
        },
        "garch": {
            "model": "Gaussian GARCH(1,1)",
            "fit_window": "full available feature history; research diagnostic only",
            **garch,
            "walk_forward_predictions": dataframe_records_json_safe(garch_predictions),
            "walk_forward_evaluation": garch_evaluation,
            "walk_forward_probability_type": "one-step-ahead conditional variance; forward realized volatility fields are evaluation labels only",
        },
        "limitations": [
            "This first implementation is a research prototype, not a trading signal.",
            "HMM state labels are statistical clusters, not predefined bull/bear labels.",
            "GARCH estimates market-level volatility only; stock-level risk budgets are not implemented yet.",
            "HMM probabilities are available only after the close and must not be used to simulate same-day execution.",
            "HMM walk-forward refits use prior data only; full-history GARCH is a diagnostic and is not a historical trading signal.",
            "State-conditioned forward returns are evaluation labels; they are not model inputs or same-day returns.",
            "Strategy value still requires a separate point-in-time, cost-aware comparison against the existing baseline.",
        ],
    }
    output = Path(args.output).expanduser()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Run independent A-share HMM/GARCH research")
    parser.add_argument("--db-path", default=str(DEFAULT_DB))
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    parser.add_argument("--start-date", default=None)
    parser.add_argument("--states", type=int, choices=(2, 3, 4), default=3)
    parser.add_argument("--train-window", type=int, default=756)
    parser.add_argument("--refit-every", type=int, default=21)
    parser.add_argument("--min-train", type=int, default=300)
    parser.add_argument("--single-state", action="store_true", help="only fit --states instead of comparing 2/3/4 states")
    args = parser.parse_args()
    result = run(args)
    print(json.dumps({
        "output": str(Path(args.output).expanduser()),
        "feature_rows": result["data"]["feature_rows"],
        "prediction_rows": len(result["hmm"]["predictions"]),
        "regimes": result["hmm"]["regime_summaries"],
        "garch": result["garch"]["forecasts"],
        "garch_walk_forward_evaluation": result["garch"]["walk_forward_evaluation"],
        "hmm_state_counts": list(result["hmm"]["state_count_comparison"]),
        "research_only": True,
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
