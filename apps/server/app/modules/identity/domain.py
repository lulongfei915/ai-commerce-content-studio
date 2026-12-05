from enum import Enum


class Permission(str, Enum):
    VIEW = "view"
    MANAGE = "manage"
    CREATE = "create"
    REVIEW = "review"
    ADOPT = "adopt"
    DOWNLOAD = "download"


class Role(str, Enum):
    ADMIN = "admin"
    DESIGNER = "designer"
    REVIEWER = "reviewer"
    VIEWER = "viewer"


STUDIO_SLUG = "studio"
STUDIO_ROLES = {"supervisor": Role.ADMIN, "operator": Role.DESIGNER}


_GRANTS = {
    Role.ADMIN: frozenset(Permission),
    Role.DESIGNER: frozenset(
        {Permission.VIEW, Permission.CREATE, Permission.ADOPT, Permission.DOWNLOAD}
    ),
    Role.REVIEWER: frozenset({Permission.VIEW, Permission.REVIEW, Permission.DOWNLOAD}),
    Role.VIEWER: frozenset({Permission.VIEW}),
}


def permissions(
    role: Role, download_allowed: bool, *, shared_studio: bool = False
) -> frozenset[Permission]:
    if shared_studio:
        if role == Role.ADMIN:
            return _GRANTS[Role.ADMIN]
        if role == Role.DESIGNER:
            return frozenset({Permission.VIEW, Permission.CREATE, Permission.DOWNLOAD})
        return frozenset()
    return _GRANTS[role] if download_allowed else _GRANTS[role] - {Permission.DOWNLOAD}
