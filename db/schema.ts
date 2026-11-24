import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
export const choirs = sqliteTable('choirs', {
 id: text('id').primaryKey(), owner: text('owner').notNull(),
 state: text('state').notNull(), revision: integer('revision').notNull().default(0),
 createdAt: text('created_at').notNull(),
});
export const songDictionaries = sqliteTable('song_dictionaries', {
 userId: text('user_id').primaryKey(), titles: text('titles').notNull().default('[]'),
});
export const singingDictionaries = sqliteTable('singing_dictionaries', {
 userId: text('user_id').primaryKey(), titles: text('titles').notNull().default('[]'),
});
