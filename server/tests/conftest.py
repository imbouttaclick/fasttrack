import pytest
from django.core.management import call_command
from apps.accounts.security import reset_rate_limiter


@pytest.fixture(autouse=True)
def _clean_rate_limiter():
    reset_rate_limiter()
    yield
    reset_rate_limiter()


@pytest.fixture
def seeded_db(db):
    call_command("seed_demo")
    return True
