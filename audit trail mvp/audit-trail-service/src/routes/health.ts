import { Router } from 'express';
import { HealthController } from '../controllers/health.controller';

export function createHealthRouter(
  controller: HealthController = new HealthController()
): Router {
  const router = Router();

  router.get('/health', controller.ready);
  router.get('/health/live', controller.live);
  router.get('/health/ready', controller.ready);

  return router;
}

export const healthRouter = createHealthRouter();
