import numpy as np
import pandas as pd
import pytest

from src.quant_research import (GaussianHMM, FEATURES, add_garch_realized_labels, dataframe_records_json_safe, evaluate_garch_forecasts, fit_garch11, walk_forward_garch, walk_forward_hmm)


def test_hmm_filtered_probabilities_are_normalized_and_causal():
    rng = np.random.default_rng(11)
    x = np.vstack([
        rng.normal(loc=[-0.5, -0.7, 0.5], scale=0.5, size=(180, 3)),
        rng.normal(loc=[0.6, 0.8, -0.3], scale=0.5, size=(180, 3)),
    ])
    model = GaussianHMM.fit(x, 2, max_iter=60)
    probs = model.filtered_probabilities(x[-20:])
    assert probs.shape == (20, 2)
    assert np.allclose(probs.sum(axis=1), 1.0)
    assert np.isfinite(probs).all()


def test_hmm_rejects_insufficient_or_invalid_data():
    with pytest.raises(ValueError):
        GaussianHMM.fit(np.ones((20, 2)), 2)
    with pytest.raises(ValueError):
        GaussianHMM.fit(np.full((100, 2), np.nan), 2)


def test_walk_forward_predictions_start_after_training_and_are_oos():
    rng = np.random.default_rng(4)
    values = rng.normal(size=(380, len(FEATURES)))
    values[:, 1] = np.abs(values[:, 1])
    frame = pd.DataFrame(values, columns=FEATURES,
                         index=pd.date_range("2020-01-01", periods=380, freq="B"))
    result = walk_forward_hmm(frame, n_states=2, train_window=320,
                              refit_every=15, min_train=300)
    assert len(result) == 80
    assert result["is_out_of_sample"].all()
    assert (pd.to_datetime(result["training_end"]) < pd.to_datetime(result["trade_date"])).all()
    assert np.allclose(result[["state_0_probability", "state_1_probability"]].sum(axis=1), 1.0)


def test_garch_forecast_has_positive_risk_and_stationary_persistence():
    rng = np.random.default_rng(3)
    returns = rng.normal(0.0003, 0.012, 700)
    result = fit_garch11(returns)
    assert 0 < result["persistence"] < 1
    assert result["forecasts"]["5"]["annualized_volatility_pct"] > 0
    assert result["forecasts"]["20"]["cumulative_volatility_pct"] > 0



def test_walk_forward_garch_uses_prior_data_and_labels_are_separate():
    rng = np.random.default_rng(31)
    returns = rng.normal(0.0002, 0.01, 380)
    dates = pd.date_range("2022-01-03", periods=len(returns), freq="B")
    forecasts = walk_forward_garch(returns, dates, train_window=320,
                                   refit_every=20, min_train=300)
    assert len(forecasts) == 80
    assert forecasts["is_out_of_sample"].all()
    assert (pd.to_datetime(forecasts["training_end"]) < pd.to_datetime(forecasts["trade_date"])).all()
    assert (forecasts["forecast_5d_cumulative_volatility_pct"] > 0).all()
    labeled = add_garch_realized_labels(forecasts, returns, dates)
    assert "evaluation_realized_5d_volatility_pct" in labeled
    assert "baseline_5d_volatility_forecast_pct" in labeled
    assert labeled["evaluation_realized_5d_volatility_pct"].notna().any()
    metrics = evaluate_garch_forecasts(labeled)
    assert metrics["5d"]["garch"]["samples"] > 0
    assert metrics["5d"]["trailing_20d_baseline"]["samples"] > 0



def test_json_safe_records_convert_nan_to_null():
    frame = pd.DataFrame({"valid": [1.25], "missing": [np.nan]})
    records = dataframe_records_json_safe(frame)
    assert records == [{"valid": 1.25, "missing": None}]
