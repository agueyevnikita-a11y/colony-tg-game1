import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getInitDataFromRequest } from '@/lib/server/telegram-auth';
import { ensurePlayer } from '@/lib/server/game';
import { sql } from '@/lib/server/db';
import { PRODUCTS } from '@/lib/game/config';
import { permanentProductOwned } from '@/lib/game/product-ownership';
import { assertFeature } from '@/lib/server/feature-flags';
export const runtime='nodejs';
type ProductId=keyof typeof PRODUCTS;
const invoiceText: Record<ProductId, { title: string; label: string; description: string }> = {
  premium_30d: {
    title: `Premium на ${PRODUCTS.premium_30d.days} дней`, label: 'Бонусы в Colony Games',
    description: 'Строй быстрее и добывай больше ресурсов. Без автопродления.',
  },
  theme_neon: {
    title: 'Неоновый город', label: 'Тема города',
    description: 'Оформи город в неоновых цветах. Выбери тему в разделе «Моё оформление».',
  },
  weather_aurora: {
    title: 'Северное сияние', label: 'Эффект неба',
    description: 'Добавь в небо над городом полярное сияние. Включи его в разделе «Моё оформление».',
  },
  frame_orbit: {
    title: 'Орбитальная рамка', label: 'Оформление профиля',
    description: 'Примерь рамку «Орбита» в разделе «Моё оформление».',
  },
  founder_pack: {
    title: 'Набор основателя', label: 'Четыре предмета',
    description: 'В набор входят знак, монумент, рамка и небо основателя.',
  },
};

export async function POST(request:Request){
  try{
    const auth=getInitDataFromRequest(request);const userId=await ensurePlayer(auth.user,auth.startParam);
    await sql.begin(async tx=>{await assertFeature(tx,userId,'stars_shop');});
    const body:unknown=await request.json();
    const productId=body && typeof body==='object' && !Array.isArray(body) ? (body as {productId?:unknown}).productId : undefined;
    if(typeof productId!=='string' || !Object.hasOwn(PRODUCTS,productId))throw new Error('Товар не найден');
    const product=PRODUCTS[productId as ProductId];
    if(product.kind!=='premium'){
      const ownerships=await sql<{cosmetic_id:string;expires_at:null}[]>`
        SELECT cosmetic_id,expires_at FROM user_cosmetics WHERE user_id=${userId} AND expires_at IS NULL
      `;
      if(permanentProductOwned(productId,ownerships))throw new Error(product.kind==='bundle'?'Все предметы набора уже есть у тебя навсегда':'Этот предмет уже есть у тебя навсегда');
    }
    const token=process.env.BOT_TOKEN;if(!token)throw new Error('BOT_TOKEN is not configured');
    const payload=`shop:${productId}:${crypto.randomUUID()}`.slice(0,128);
    // assertFeature checks the player's rollout bucket. Recheck the master switch
    // and any personal ban in the write itself, even for individually enabled users.
    const [purchase]=await sql<{id:string}[]>`
      INSERT INTO purchases(user_id,product_id,stars_paid,invoice_payload)
      SELECT ${userId},${productId},${product.stars},${payload}
      FROM feature_flags f
      LEFT JOIN feature_flag_overrides o ON o.flag_key=f.flag_key AND o.user_id=${userId}
      WHERE f.flag_key='stars_shop' AND f.enabled AND f.rollout_percent>0
        AND o.enabled IS NOT FALSE
      RETURNING id
    `;
    if(!purchase)throw new Error('Покупки за Stars временно недоступны. Помощь: /paysupport.');
    const { title, label, description } = invoiceText[productId as ProductId];
    const tgResponse=await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title,description,payload,currency:'XTR',prices:[{label,amount:product.stars}]})});
    const data=await tgResponse.json() as any;if(!data.ok)throw new Error(data.description??'Telegram invoice error');
    return NextResponse.json({ok:true,invoiceLink:data.result,purchaseId:purchase.id});
  }catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:'Unknown error'},{status:400});}
}
