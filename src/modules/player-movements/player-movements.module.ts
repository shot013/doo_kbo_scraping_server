import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GameModule } from '../game/game.module';
import { PlayerMovementsController } from './application/player-movements.controller';
import { PlayerMovementsService } from './application/player-movements.service';
import { PLAYER_TRANSACTION_REPOSITORY } from './domain/repositories/player-transaction.repository';
import { PlayerTransactionOrmEntity } from './infrastructure/orm/player-transaction.orm-entity';
import { PlayerTransactionRepositoryImpl } from './infrastructure/repositories/player-transaction.repository.impl';

/**
 * 전력 보강 현황 (KAN-113): KBO 선수 이동 공시 저장과 앱 조회 API. 수집은 scrape 모듈이 한다.
 * 시즌 대비 기간을 한국시리즈 결과로 정하므로 game 모듈의 service를 쓴다.
 */
@Module({
  imports: [TypeOrmModule.forFeature([PlayerTransactionOrmEntity]), GameModule],
  controllers: [PlayerMovementsController],
  providers: [
    PlayerMovementsService,
    {
      provide: PLAYER_TRANSACTION_REPOSITORY,
      useClass: PlayerTransactionRepositoryImpl,
    },
  ],
  exports: [PlayerMovementsService],
})
export class PlayerMovementsModule {}
