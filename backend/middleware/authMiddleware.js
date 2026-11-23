
function requireLogin(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.status(401).json({
            message: 'Please log in to access this resource.'
        });
    }

    next();
}

function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.session || !req.session.user) {
            return res.status(401).json({
                message: 'Please log in first.'
            });
        }

        const userRoles = req.session.user.roles || [];

        const hasPermission = allowedRoles.some(role =>
            userRoles.includes(role)
        );

        if (!hasPermission) {
            return res.status(403).json({
                message: 'You do not have permission to access this resource.'
            });
        }

        next();
    };
}

module.exports = {
    requireLogin,
    requireRole
};
