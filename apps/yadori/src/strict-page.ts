import { z } from 'zod';

// Before anything else loads, as schemas are made as their modules load: the window's policy allows no eval, which zod would otherwise try and be refused
z.config({ jitless: true });
