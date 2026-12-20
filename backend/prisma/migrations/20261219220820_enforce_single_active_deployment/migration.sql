CREATE UNIQUE INDEX "Deployment_one_active_per_target"
ON "Deployment" ("targetId")
WHERE "status" IN (
    'PENDING',
    'PREPARING',
    'DEPLOYING',
    'ANALYZING',
    'ROLLING_BACK'
);
