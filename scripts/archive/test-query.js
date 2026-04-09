const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function run() {
    const q1 = await prisma.$queryRawUnsafe(`
        SELECT COUNT(DISTINCT c.concept_id) as count
        FROM public.concept c
        JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
        JOIN public.concept_name cn ON c.concept_id = cn.concept_id
        WHERE 
          LOWER(cc.name) = 'drug'
          AND c.retired = false
          AND cn.voided = false
          AND LOWER(cn.name) ILIKE '%cetirizine%'
    `);
    console.log('concept table cetirizine count:', q1);
    
    // what about drug table?
    const q2 = await prisma.$queryRawUnsafe(`
        SELECT COUNT(*)
        FROM public.drug
        WHERE name ILIKE '%cetirizine%'
    `);
    console.log('drug table cetirizine count:', q2);
}
run();
